from datetime import timezone

from django.contrib import admin
from django.contrib.admin.views.main import ChangeList
from django.db.models import F
from django.urls import reverse
from safedelete.models import SafeDeleteModel

from .admin_filters import Archive

DATES = ("created_at", "updated_at")
DATE_FIELDS = ("created_utc", "updated_utc")
NEWEST = ("-created_at", "-pk")


class NullsLastChangeList(ChangeList):
    def get_ordering(self, request, queryset):
        ordering = super().get_ordering(request, queryset)
        result = []
        for term in ordering:
            if (
                isinstance(term, str)
                and term.lstrip("-") in self.model_admin.nullable_columns
            ):
                field = F(term.lstrip("-"))
                term = (
                    field.desc(nulls_last=True)
                    if term.startswith("-")
                    else field.asc(nulls_last=True)
                )
            result.append(term)
        return result


class SearchAdmin:
    nullable_columns = ()
    search_help_text = "Use #123 for an exact record ID."
    list_per_page = 50

    def get_changelist(self, request, **kwargs):
        return NullsLastChangeList

    def get_search_results(self, request, queryset, search_term):
        if search_term.startswith("#") and search_term[1:].isdecimal():
            digits = search_term[1:]
            if len(digits) > 19 or int(digits) > 2**63 - 1:
                return queryset.none(), False
            return queryset.filter(pk=int(digits)), False
        return super().get_search_results(request, queryset, search_term)


class RelatedLinks:
    change_form_template = "admin/related_form.html"
    related_lists = ()

    def render_change_form(
        self, request, context, add=False, change=False, form_url="", obj=None
    ):
        links = []
        if obj and not getattr(obj, "deleted", None):
            for model, field, label in self.related_lists:
                target = self.admin_site.get_model_admin(model)
                if target.has_view_or_change_permission(request):
                    url = reverse(
                        "admin:%s_%s_changelist"
                        % (model._meta.app_label, model._meta.model_name)
                    )
                    links.append((f"{url}?{field}__id__exact={obj.pk}", label))
        context["related_lists"] = links
        return super().render_change_form(request, context, add, change, form_url, obj)


class InspectionOnly:
    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


def utc_stamp(value):
    if value is None:
        return None
    return value.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


class Dates:
    readonly_fields = DATE_FIELDS

    @admin.display(description="Created (UTC)", ordering="created_at")
    def created_utc(self, obj):
        return utc_stamp(obj.created_at)

    @admin.display(description="Updated (UTC)", ordering="updated_at")
    def updated_utc(self, obj):
        return utc_stamp(obj.updated_at)


class RecordAdmin(SearchAdmin, Dates, admin.ModelAdmin):
    ordering = NEWEST
    date_hierarchy = "created_at"
    list_filter = DATES
    actions = None
    inline_limits = {}

    def get_fields(self, request, obj=None):
        fields = super().get_fields(request, obj)
        if obj and getattr(obj, "deleted", None) and "deleted" not in fields:
            return (*fields, "deleted", "deleted_by_cascade")
        return fields

    def get_list_display(self, request):
        fields = (*super().get_list_display(request), *DATE_FIELDS)
        if self.show_archive(request):
            fields += ("deleted", "deleted_by_cascade")
        return fields

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        if obj and getattr(obj, "deleted", None):
            return (*fields, "deleted", "deleted_by_cascade")
        return fields

    def show_archive(self, request):
        return (
            request.user.is_superuser
            and issubclass(self.model, SafeDeleteModel)
            and request.GET.get("archive") in ("deleted", "all")
        )

    def get_list_filter(self, request):
        filters = super().get_list_filter(request)
        if request.user.is_superuser and issubclass(self.model, SafeDeleteModel):
            return (Archive, *filters)
        return filters

    def get_queryset(self, request):
        if self.show_archive(request):
            return self.model.all_objects.order_by(*self.get_ordering(request))
        return super().get_queryset(request)

    def get_object(self, request, object_id, from_field=None):
        obj = super().get_object(request, object_id, from_field)
        if (
            obj is None
            and request.user.is_superuser
            and issubclass(self.model, SafeDeleteModel)
            and not from_field
            and object_id.isdecimal()
            and len(object_id) < 19
        ):
            obj = self.model.deleted_objects.filter(pk=object_id).first()
        return obj

    def get_inlines(self, request, obj):
        if obj and getattr(obj, "deleted", None):
            return ()
        inlines = super().get_inlines(request, obj)
        if obj and self.inline_limits:
            # Bound the number of generated forms. Full lists remain linked.
            return tuple(
                inline
                for inline in inlines
                if inline not in self.inline_limits
                or not getattr(obj, self.inline_limits[inline]).all()[50:51].exists()
            )
        return inlines

    def has_change_permission(self, request, obj=None):
        return not getattr(obj, "deleted", None) and super().has_change_permission(
            request, obj
        )

    def has_delete_permission(self, request, obj=None):
        return not getattr(obj, "deleted", None) and super().has_delete_permission(
            request, obj
        )

    @admin.display(ordering="user__username", description="User")
    def account(self, obj):
        return obj.user.username

    @admin.display(ordering="songbook__title", description="Songbook")
    def book(self, obj):
        return str(obj.songbook)

    @admin.display(ordering="song__title", description="Song")
    def title(self, obj):
        return obj.song.title

    @admin.display(ordering="song__artist", description="Artist")
    def artist(self, obj):
        return obj.song.artist
