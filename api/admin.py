from django.contrib import admin
from django.contrib.admin.models import ADDITION, LogEntry
from django.contrib.auth.admin import GroupAdmin, UserAdmin
from django.contrib.auth.models import Group, User
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import (
    Case,
    CharField,
    Count,
    Exists,
    F,
    OuterRef,
    Prefetch,
    Q,
    Subquery,
    When,
)
from django.db.models.functions import Cast, Coalesce
from django.forms.models import BaseInlineFormSet
from django.urls import reverse
from django.utils.html import format_html
from django.utils.text import Truncator
from social_django.admin import UserSocialAuthOption
from social_django.models import Association, Nonce, UserSocialAuth

from . import admin_filters as filters
from .admin_base import (
    DATE_FIELDS,
    DATES,
    Dates,
    InspectionOnly,
    RecordAdmin,
    RelatedLinks,
    SearchAdmin,
    utc_stamp,
)
from .admin_import import TabImport
from .broadcast import broadcast_songbook_update
from .models import (
    Like,
    Membership,
    Song,
    Songbook,
    SongbookUserPosition,
    SongEntry,
    SongMemo,
    UserProfile,
    WishlistSong,
)

BOOK_SEARCH = ("songbook__title", "songbook__session_key")
SONG_SEARCH = ("song__title", "song__artist")
RECENT = ("-updated_at", "-pk")


class MembershipFormSet(BaseInlineFormSet):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Keep owner management available even when a book has many participants.
        if self.instance.pk and self.queryset[50:51].exists():
            self.queryset = self.queryset.filter(type=Membership.MemberType.OWNER)

    def clean(self):
        super().clean()
        if any(self.errors):
            return
        # Include existing rows omitted from the submission (e.g. a concurrent join).
        owners = set(
            Membership.objects.filter(
                songbook_id=self.instance.pk, type=Membership.MemberType.OWNER
            ).values_list("pk", flat=True)
        )
        new_owner = False
        for form in self.forms:
            if not form.cleaned_data:
                continue
            owners.discard(form.instance.pk)
            if (
                not self._should_delete_form(form)
                and form.instance.type == Membership.MemberType.OWNER
            ):
                if form.instance.pk:
                    owners.add(form.instance.pk)
                else:
                    new_owner = True
        if not owners and not new_owner:
            raise ValidationError("A songbook must have at least one owner.")


class MembershipInline(Dates, admin.TabularInline):
    model = Membership
    verbose_name_plural = "Memberships (owners only for books with over 50 members)"
    formset = MembershipFormSet
    extra = 0
    ordering = ("type", "user__username")
    autocomplete_fields = ("user",)

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("user")


class LikeInline(InspectionOnly, Dates, admin.TabularInline):
    model = Like
    extra = 0
    ordering = ("-created_at",)

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("user")


class SongMemoInline(Dates, admin.TabularInline):
    model = SongMemo
    extra = 0
    autocomplete_fields = ("user",)
    ordering = ("-updated_at",)

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("user", "song")


def related_count(queryset, field):
    # Independent counts avoid multiplying songs by memberships on busy books.
    counts = (
        queryset.filter(**{field: OuterRef("pk")})
        .values(field)
        .annotate(total=Count("pk"))
    )
    return Coalesce(Subquery(counts.values("total")), 0)


@admin.register(Song)
class SongAdmin(TabImport, RelatedLinks, RecordAdmin):
    search_help_text = "Search artist, title, URL, Spotify ID or #ID."
    list_display = (
        "artist",
        "title",
        "rating",
        "votes",
        "transpose",
        "has_tab",
        "has_spotify",
        "entries",
    )
    ordering = ("artist", "title", "pk")
    nullable_columns = ("rating", "votes", "transpose")
    list_filter = (
        filters.HasTab,
        filters.HasSpotify,
        "transpose",
        filters.Rating,
        filters.Votes,
        *DATES,
    )
    search_fields = ("artist", "title", "url", "spotify_ID")
    related_lists = (
        (SongEntry, "song", "Song entries"),
        (SongMemo, "song", "Memos"),
        (Like, "song_entry__song", "Likes"),
    )
    inlines = (SongMemoInline,)
    inline_limits = {SongMemoInline: "song_memos"}

    def save_model(self, request, obj, form, change):
        # A concurrent import must survive edits to ordinary metadata.
        if change:
            obj.save(update_fields=[*form.changed_data, "updated_at"])
        else:
            super().save_model(request, obj, form, change)

    def get_queryset(self, request):
        qs = (
            super()
            .get_queryset(request)
            .annotate(tab_present=filters.HAS_TAB, spotify_present=filters.HAS_SPOTIFY)
        )
        if request.user.has_perm("api.view_songentry"):
            qs = qs.annotate(
                entry_count=related_count(
                    SongEntry.objects.filter(songbook__deleted=None), "song"
                )
            )
        return qs.defer("content") if request.method == "GET" else qs

    def get_list_display(self, request):
        columns = super().get_list_display(request)
        if not request.user.has_perm("api.view_songentry"):
            return tuple(c for c in columns if c != "entries")
        return columns

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        return (*fields, "url", "content") if obj else fields

    def has_delete_permission(self, request, obj=None):
        return super().has_delete_permission(request, obj) and (
            obj is None or not (obj.song_entries.exists() or obj.song_memos.exists())
        )

    @admin.display(boolean=True, ordering="tab_present")
    def has_tab(self, obj):
        return obj.tab_present

    @admin.display(boolean=True, ordering="spotify_present", description="Spotify ID")
    def has_spotify(self, obj):
        return obj.spotify_present

    @admin.display(ordering="entry_count")
    def entries(self, obj):
        return obj.entry_count


@admin.register(Songbook)
class SongbookAdmin(RelatedLinks, RecordAdmin):
    search_help_text = "Search title, session key, theme or #ID."
    ordering = RECENT
    date_hierarchy = "updated_at"
    list_display = (
        "title",
        "session_key",
        "is_noodle_mode",
        "theme",
        "owners",
        "member_count",
        "entries",
        "current_song_position",
        "last_nav_action_taken_at",
    )
    nullable_columns = ("last_nav_action_taken_at",)
    list_filter = (
        "is_noodle_mode",
        ("theme", admin.EmptyFieldListFilter),
        "last_nav_action_taken_at",
        filters.HasEntries,
        filters.HasOwner,
        *DATES,
    )
    search_fields = ("session_key", "title", "theme")
    readonly_fields = (
        *DATE_FIELDS,
        "session_key",
        "current_song_position",
        "last_nav_action_taken_at",
        "playback_version",
        "last_advance_automatic",
    )
    related_lists = (
        (SongEntry, "songbook", "Queue"),
        (Membership, "songbook", "Memberships"),
        (SongbookUserPosition, "songbook", "Saved positions"),
        (Like, "song_entry__songbook", "Likes"),
    )
    inlines = (MembershipInline,)

    def has_add_permission(self, request):
        return super().has_add_permission(request) and request.user.has_perms(
            ["api.add_membership", "auth.view_user"]
        )

    def has_delete_permission(self, request, obj=None):
        return False

    def get_search_fields(self, request):
        if request.user.has_perm("api.view_membership"):
            return (*self.search_fields, "members__username")
        return self.search_fields

    def get_list_filter(self, request):
        return tuple(
            f
            for f in super().get_list_filter(request)
            if (f != filters.HasOwner or request.user.has_perm("api.view_membership"))
            and (f != filters.HasEntries or request.user.has_perm("api.view_songentry"))
        )

    def get_list_display(self, request):
        hidden = set()
        if not request.user.has_perm("api.view_membership"):
            hidden.update(("owners", "member_count"))
        if not request.user.has_perm("api.view_songentry"):
            hidden.add("entries")
        return tuple(f for f in super().get_list_display(request) if f not in hidden)

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        if (
            request.method == "POST"
            and request.resolver_match
            and request.resolver_match.url_name == "api_songbook_change"
        ):
            return qs.select_for_update()
        if request.user.has_perm("api.view_songentry"):
            qs = qs.annotate(
                entry_count=related_count(
                    SongEntry.objects.filter(song__deleted=None), "songbook"
                )
            )
        if request.user.has_perm("api.view_membership"):
            owners = Membership.objects.filter(type=Membership.MemberType.OWNER)
            qs = qs.annotate(
                has_owner=Exists(owners.filter(songbook=OuterRef("pk"))),
                members_total=related_count(Membership.objects.all(), "songbook"),
            ).prefetch_related(
                Prefetch(
                    "membership_set",
                    queryset=owners.select_related("user").order_by("user__username"),
                    to_attr="owner_rows",
                )
            )
        return qs

    @admin.display(description="Owners")
    def owners(self, obj):
        return ", ".join(row.user.username for row in obj.owner_rows) or "No owner"

    @admin.display(ordering="members_total", description="Members")
    def member_count(self, obj):
        return obj.members_total

    @admin.display(ordering="entry_count", description="Queue")
    def entries(self, obj):
        return format_html(
            '<a href="{}?songbook__id__exact={}">{}</a>',
            reverse("admin:api_songentry_changelist"),
            obj.pk,
            obj.entry_count,
        )

    def save_model(self, request, obj, form, change):
        if change and "is_noodle_mode" in form.changed_data:
            obj.invalidate_playback()
        super().save_model(request, obj, form, change)
        transaction.on_commit(lambda: broadcast_songbook_update(obj.session_key))


@admin.register(SongEntry)
class SongEntryAdmin(InspectionOnly, RelatedLinks, RecordAdmin):
    search_help_text = "Search book title, session key, song, artist, requester or #ID."
    list_display = (
        "book",
        "position",
        "song_link",
        "artist",
        "requester",
        "is_flagged",
        "num_likes",
        "play_time",
    )
    list_filter = (
        filters.BookID,
        filters.SongID,
        filters.RequesterID,
        "is_flagged",
        "songbook__is_noodle_mode",
        ("songbook__theme", admin.EmptyFieldListFilter),
        filters.HasRequester,
        filters.HasLikes,
        filters.HasPlayTime,
        *DATES,
    )
    ordering = ("songbook__title", "songbook_id", "position", "pk")
    nullable_columns = ("play_time", "requested_by__username")
    search_fields = (*BOOK_SEARCH, *SONG_SEARCH, "requested_by__username")
    list_select_related = ("song", "songbook", "requested_by")
    related_lists = ((Like, "song_entry", "Likes"),)
    inlines = (LikeInline,)
    inline_limits = {LikeInline: "song_entry_likes"}

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        if not self.show_archive(request):
            qs = qs.filter(song__deleted=None, songbook__deleted=None)
        if request.user.has_perm("api.view_like"):
            qs = qs.annotate(like_count=Count("like"))
        return qs.select_related(*self.list_select_related).defer("song__content")

    def get_list_display(self, request):
        columns = super().get_list_display(request)
        if not request.user.has_perm("api.view_like"):
            columns = tuple(c for c in columns if c != "num_likes")
        if not request.user.has_perm("api.view_song"):
            columns = tuple("title" if c == "song_link" else c for c in columns)
        return columns

    def get_list_filter(self, request):
        return tuple(
            f
            for f in super().get_list_filter(request)
            if f != filters.HasLikes or request.user.has_perm("api.view_like")
        )

    @admin.display(ordering="song__title", description="Song")
    def song_link(self, obj):
        if obj.song.deleted:
            return f"{obj.song.title} (archived)"
        return format_html(
            '<a href="{}">{}</a>',
            reverse("admin:api_song_change", args=[obj.song_id]),
            obj.song.title,
        )

    @admin.display(ordering="requested_by__username")
    def requester(self, obj):
        return obj.requested_by

    @admin.display(ordering="like_count", description="Number of likes")
    def num_likes(self, obj):
        return obj.like_count


@admin.register(SongMemo)
class SongMemoAdmin(RecordAdmin):
    search_help_text = "Search user, artist, title, memo text or #ID."
    list_filter = (filters.MemoStatus, filters.UserID, filters.SongID, *DATES)
    list_display = ("account", "title", "artist", "status", "preview")
    list_select_related = ("user", "song")
    autocomplete_fields = ("user", "song")
    search_fields = ("user__username", *SONG_SEARCH, "text")
    date_hierarchy = "updated_at"

    def get_ordering(self, request):
        return (
            Case(When(text="pending", then=0), default=1),
            Case(When(text="pending", then=F("created_at"))),
            "-updated_at",
            "pk",
        )

    def get_queryset(self, request):
        return (
            super()
            .get_queryset(request)
            .filter(song__deleted=None)
            .select_related(*self.list_select_related)
            .defer("song__content")
            .annotate(
                memo_status=Case(
                    When(text="pending", then=0),
                    When(Q(text=None) | Q(text=""), then=1),
                    default=2,
                )
            )
        )

    @admin.display(ordering="memo_status")
    def status(self, obj):
        return ("Pending", "Empty", "Written")[obj.memo_status]

    @admin.display(description="Preview")
    def preview(self, obj):
        return (
            Truncator(obj.text).chars(80)
            if obj.text and obj.text != "pending"
            else None
        )


class BookRecord(InspectionOnly, RecordAdmin):
    search_help_text = "Search book title, session key, user or #ID."
    list_select_related = ("user", "songbook")
    search_fields = (*BOOK_SEARCH, "user__username")
    list_filter = (filters.BookID, filters.UserID, "songbook__is_noodle_mode", *DATES)

    def get_queryset(self, request):
        return super().get_queryset(request).filter(songbook__deleted=None)


@admin.register(Membership)
class MembershipAdmin(BookRecord):
    list_display = ("book", "account", "type")
    list_filter = ("type", *BookRecord.list_filter)


@admin.register(SongbookUserPosition)
class PositionAdmin(BookRecord):
    list_display = (
        "book",
        "account",
        "current_song_position",
        "effective_position",
        "songbook__is_noodle_mode",
    )
    ordering = RECENT
    date_hierarchy = "updated_at"
    list_filter = (filters.HasPosition, *BookRecord.list_filter)

    def get_queryset(self, request):
        # Match Songbook._resolve_entry_at_position without loading every queue.
        entries = SongEntry.objects.filter(
            songbook_id=OuterRef("songbook_id"), song__deleted=None
        )
        target = Case(
            When(songbook__is_noodle_mode=True, then=F("current_song_position")),
            default=F("songbook__current_song_position"),
        )
        return (
            super()
            .get_queryset(request)
            .alias(target_position=target)
            .annotate(
                resolved=Coalesce(
                    Subquery(
                        entries.filter(position__lte=OuterRef("target_position"))
                        .order_by("-position")
                        .values("position")[:1]
                    ),
                    Subquery(entries.order_by("position").values("position")[:1]),
                    0,
                )
            )
        )

    @admin.display(description="Effective position", ordering="resolved")
    def effective_position(self, obj):
        return obj.resolved


@admin.register(Like)
class LikeAdmin(InspectionOnly, RecordAdmin):
    search_help_text = "Search book title, session key, song, artist, user or #ID."
    list_filter = (
        filters.UserID,
        filters.LikedBookID,
        filters.LikedSongID,
        filters.EntryID,
        *DATES,
    )
    list_display = ("account", "entry", "song_entry__song__artist", "liked_book")
    list_select_related = ("user", "song_entry__song", "song_entry__songbook")
    search_fields = (
        "user__username",
        *("song_entry__" + s for s in (*BOOK_SEARCH, *SONG_SEARCH)),
    )

    def get_queryset(self, request):
        return (
            super()
            .get_queryset(request)
            .filter(
                song_entry__deleted=None,
                song_entry__song__deleted=None,
                song_entry__songbook__deleted=None,
            )
            .select_related(*self.list_select_related)
            .defer("song_entry__song__content")
        )

    def get_list_display(self, request):
        fields = super().get_list_display(request)
        return (
            tuple("song_entry__song__title" if f == "entry" else f for f in fields)
            if not request.user.has_perm("api.view_songentry")
            else fields
        )

    @admin.display(description="Songbook", ordering="song_entry__songbook__title")
    def liked_book(self, obj):
        return str(obj.song_entry.songbook)

    def lookup_allowed(self, lookup, value, request=None):
        if lookup in ("song_entry__song__id__exact", "song_entry__songbook__id__exact"):
            return True
        return super().lookup_allowed(lookup, value, request)

    @admin.display(ordering="song_entry__song__title", description="Song entry")
    def entry(self, obj):
        return format_html(
            '<a href="{}">{}</a>',
            reverse("admin:api_songentry_change", args=[obj.song_entry_id]),
            obj.song_entry.song.title,
        )


@admin.register(WishlistSong)
class WishlistAdmin(RecordAdmin):
    search_help_text = "Search artist, title, user or #ID."
    list_display = ("account", "artist", "title")
    list_filter = (filters.CatalogMatch, filters.UserID, *DATES)
    search_fields = ("user__username", "artist", "title")
    autocomplete_fields = ("user",)
    list_select_related = ("user",)


PROFILE_FIELDS = ("is_showing_chords", "is_day_mode", "columns_to_display")


@admin.register(UserProfile)
class ProfileAdmin(RecordAdmin):
    search_help_text = "Search username, email, name or #ID."
    fields = ("user", *PROFILE_FIELDS, *DATE_FIELDS)
    list_display = ("account", *PROFILE_FIELDS)
    ordering = RECENT
    date_hierarchy = "updated_at"
    list_filter = (*PROFILE_FIELDS, filters.UserID, *DATES)
    search_fields = (
        "user__username",
        "user__email",
        "user__first_name",
        "user__last_name",
    )
    list_select_related = ("user",)
    readonly_fields = ("user", *DATE_FIELDS)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_queryset(self, request):
        return super().get_queryset(request).defer("token")

    def lookup_allowed(self, lookup, value, request=None):
        return lookup.split("__")[0] != "token" and super().lookup_allowed(
            lookup, value, request
        )


class ProfileInline(InspectionOnly, Dates, admin.StackedInline):
    model = UserProfile
    fields = (*PROFILE_FIELDS, *DATE_FIELDS)
    extra = 0


admin.site.unregister(Group)


@admin.register(Group)
class AccessGroupAdmin(SearchAdmin, GroupAdmin):
    list_display = ("name", "created_in_admin")
    readonly_fields = ("created_in_admin",)
    nullable_columns = ("admin_creation",)

    def get_queryset(self, request):
        # Groups have no intrinsic creation date. Only report observed additions.
        additions = LogEntry.objects.filter(
            content_type=ContentType.objects.get_for_model(Group),
            object_id=Cast(OuterRef("pk"), CharField()),
            action_flag=ADDITION,
        ).order_by("-action_time")
        return (
            super()
            .get_queryset(request)
            .annotate(admin_creation=Subquery(additions.values("action_time")[:1]))
        )

    @admin.display(
        description="Created in admin (UTC)",
        ordering="admin_creation",
        empty_value="Unknown",
    )
    def created_in_admin(self, obj):
        return utc_stamp(getattr(obj, "admin_creation", None)) or "Unknown"


admin.site.unregister(User)


@admin.register(User)
class AccountAdmin(SearchAdmin, RelatedLinks, UserAdmin):
    search_help_text = "Search username, email, name or #ID."
    list_display = (*UserAdmin.list_display, "is_active", "date_joined", "last_login")
    list_filter = (
        *UserAdmin.list_filter,
        "date_joined",
        "last_login",
        filters.NeverLoggedIn,
        filters.HasProfile,
    )
    ordering = ("-date_joined", "-pk")
    nullable_columns = ("last_login",)
    date_hierarchy = "date_joined"
    readonly_fields = ("date_joined", "last_login", "joined_utc", "login_utc")
    fieldsets = (
        *UserAdmin.fieldsets[:-1],
        ("Important dates", {"fields": ("joined_utc", "login_utc")}),
    )

    @admin.display(description="Date joined (UTC)")
    def joined_utc(self, obj):
        return utc_stamp(obj.date_joined)

    @admin.display(description="Last login (UTC)", empty_value="Never")
    def login_utc(self, obj):
        return utc_stamp(obj.last_login) or "Never"

    inlines = (ProfileInline,)
    related_lists = (
        (UserProfile, "user", "Profile"),
        (Membership, "user", "Memberships"),
        (SongEntry, "requested_by", "Requests"),
        (Like, "user", "Likes"),
        (SongMemo, "user", "Memos"),
        (WishlistSong, "user", "Wishlist"),
        (SongbookUserPosition, "user", "Saved positions"),
    )

    def has_delete_permission(self, request, obj=None):
        return False

    def get_inlines(self, request, obj):
        return self.inlines if obj else ()

    def get_list_filter(self, request):
        return tuple(
            f
            for f in self.list_filter
            if f != filters.HasProfile or request.user.has_perm("api.view_userprofile")
        )


admin.site.unregister([Association, Nonce, UserSocialAuth])


@admin.register(UserSocialAuth)
class IdentityAdmin(InspectionOnly, SearchAdmin, UserSocialAuthOption):
    search_help_text = "Search username, email, name, provider UID or #ID."
    fields = ("user", "provider", "uid", "created", "modified")
    ordering = ("-created", "-pk")
    list_filter = ("provider", "created", "modified")
    date_hierarchy = "created"

    def get_queryset(self, request):
        return super().get_queryset(request).defer("extra_data")

    def get_search_fields(self, request):
        return (*super().get_search_fields(request), "uid")

    def lookup_allowed(self, lookup, value, request=None):
        return not lookup.startswith("extra_data") and super().lookup_allowed(
            lookup, value, request
        )
