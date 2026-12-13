"""Preview an import before changing the catalog. Never store source HTML."""

from urllib.parse import urljoin, urlsplit

from curl_cffi import requests
from django import forms
from django.contrib import messages
from django.core import signing
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.validators import URLValidator
from django.db import IntegrityError, transaction
from django.http import Http404
from django.shortcuts import redirect
from django.template.response import TemplateResponse
from django.urls import path, reverse
from django.views.decorators.debug import sensitive_post_parameters

from sing_along.utils.tabs import ServerNotAvailable, TabScraper, _get_proxy_url

from .models import Song

MAX_BYTES = 2_000_000
SALT = "api.admin.tab-preview"


def validate_source(url):
    URLValidator(schemes=["https"])(url)
    parsed = urlsplit(url)
    if (
        parsed.netloc.lower()
        not in (
            "tabs.ultimate-guitar.com",
            "www.ultimate-guitar.com",
            "ultimate-guitar.com",
        )
        or "\\" in url
    ):
        raise ValidationError("Use a trusted Ultimate Guitar HTTPS URL.")


def fetch_source(url):
    for _ in range(4):
        validate_source(url)
        with requests.Session(impersonate="chrome", proxy=_get_proxy_url()) as session:
            with session.stream(
                "GET", url, timeout=8, allow_redirects=False
            ) as response:
                if response.status_code in (301, 302, 303, 307, 308):
                    url = urljoin(url, response.headers["location"])
                    continue
                if response.status_code != 200:
                    raise ValidationError("The tab provider did not return a page.")
                body = bytearray()
                for chunk in response.iter_content():
                    if len(body) + len(chunk) > MAX_BYTES:
                        raise ValidationError("The tab page exceeds 2 MB.")
                    body.extend(chunk)
                return bytes(body)
    raise ValidationError("Too many redirects.")


class ImportForm(forms.Form):
    tab_url = forms.URLField(
        required=False, label="Ultimate Guitar URL", assume_scheme="https"
    )
    tab_html = forms.CharField(
        required=False,
        widget=forms.Textarea,
        label="Or paste page HTML",
        max_length=MAX_BYTES,
    )

    def clean(self):
        data = super().clean()
        if self.errors:
            return data
        url, html = data["tab_url"], data["tab_html"]
        if bool(url) == bool(html):
            raise ValidationError("Provide exactly one URL or HTML page.")
        if len(html.encode()) > MAX_BYTES:
            raise ValidationError("The tab page exceeds 2 MB.")
        try:
            tab = TabScraper().load_tab_from_html(html or fetch_source(url))
            if (
                not isinstance(tab["content"], str)
                or not tab["content"].strip()
                or "\x00" in tab["content"]
                or not isinstance(tab["url"], str)
            ):
                raise ValidationError("Missing tab content or URL.")
            tab["content"].encode("utf-8")
            validate_source(tab["url"])
        except (
            ServerNotAvailable,
            requests.RequestsError,
            KeyError,
            TypeError,
            AttributeError,
            ValueError,
            IndexError,
            RecursionError,
        ) as error:
            raise ValidationError(
                "Could not read this tab. Check the source and try again."
            ) from error
        return {key: tab[key] for key in ("url", "content")}


class TabImport:
    def get_urls(self):
        return [
            path(
                "<int:pk>/import-tab/",
                self.admin_site.admin_view(
                    sensitive_post_parameters("tab_html", "preview")(self.import_tab)
                ),
                name="api_song_import",
            )
        ] + super().get_urls()

    def can_import(self, request, obj):
        return self.has_change_permission(request, obj) and request.user.has_perm(
            "api.import_tab"
        )

    def render_change_form(
        self, request, context, add=False, change=False, form_url="", obj=None
    ):
        if obj and self.can_import(request, obj):
            context["import_url"] = reverse("admin:api_song_import", args=[obj.pk])
        return super().render_change_form(request, context, add, change, form_url, obj)

    @staticmethod
    def confirm(request, song):
        preview = signing.loads(request.POST["preview"], salt=SALT, max_age=600)
        if preview["target"] != [song.pk, request.user.pk, song.updated_at.isoformat()]:
            raise ValidationError("The song or editor changed. Preview again.")
        song.content = preview["content"]
        song.url = preview["url"]
        song.full_clean()
        song.save(update_fields=["content", "url", "updated_at"])

    def import_tab(self, request, pk):
        try:
            song = Song.objects.get(pk=pk)
        except Song.DoesNotExist:
            raise Http404
        if not self.can_import(request, song):
            raise PermissionDenied
        confirm = request.method == "POST" and "preview" in request.POST
        form = ImportForm(
            request.POST if request.method == "POST" and not confirm else None
        )
        context = {
            **self.admin_site.each_context(request),
            "title": f"Replace tab for {song}",
            "song": song,
            "form": form,
        }
        if confirm:
            try:
                with transaction.atomic():
                    locked = Song.objects.select_for_update().get(pk=pk)
                    self.confirm(request, locked)
                    self.log_change(request, locked, "Replaced tab content and URL.")
            except (
                signing.BadSignature,
                Song.DoesNotExist,
                IntegrityError,
                ValidationError,
            ):
                context["confirmation_error"] = (
                    "Preview expired, song changed, or URL already in use. Preview again."
                )
            else:
                self.message_user(request, "Tab replaced.", messages.SUCCESS)
                return redirect("admin:api_song_change", pk)
        elif form.is_valid():
            tab = form.cleaned_data
            if Song.objects.exclude(pk=pk).filter(url=tab["url"]).exists():
                form.add_error(None, "Another active song already uses this URL.")
            else:
                context.update(
                    tab=tab,
                    preview=signing.dumps(
                        dict(
                            tab,
                            target=[pk, request.user.pk, song.updated_at.isoformat()],
                        ),
                        salt=SALT,
                        compress=True,
                    ),
                )
        return TemplateResponse(request, "admin/import_tab.html", context)
