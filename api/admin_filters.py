"""Small, bounded admin filters. Large related tables use exact ID links."""

from django.contrib import admin
from django.db.models import Exists, OuterRef, Q

from .models import Song, SongEntry, UserProfile


def yes_no(label, parameter, condition):
    class ConditionFilter(admin.SimpleListFilter):
        title = label
        parameter_name = parameter

        def lookups(self, request, model_admin):
            return (("yes", "Yes"), ("no", "No"))

        def queryset(self, request, queryset):
            if self.value() == "yes":
                return queryset.filter(condition)
            if self.value() == "no":
                return queryset.exclude(condition)
            return queryset

    return ConditionFilter


def bands(field, label, choices):
    class BandFilter(admin.SimpleListFilter):
        title = label
        parameter_name = field + "_band"

        def lookups(self, request, model_admin):
            return [(key, text) for key, text, _ in choices]

        def queryset(self, request, queryset):
            for key, _, condition in choices:
                if self.value() == key:
                    return queryset.filter(condition)
            return queryset

    return BandFilter


Rating = bands(
    "rating",
    "Rating",
    (
        ("high", "4 or higher", Q(rating__gte=4)),
        ("mid", "3 to under 4", Q(rating__gte=3, rating__lt=4)),
        ("low", "Below 3", Q(rating__lt=3)),
        ("none", "Unknown", Q(rating=None)),
    ),
)
Votes = bands(
    "votes",
    "Votes",
    (
        ("high", "100 or more", Q(votes__gte=100)),
        ("mid", "10–99", Q(votes__gte=10, votes__lt=100)),
        ("low", "Under 10", Q(votes__lt=10)),
        ("none", "Unknown", Q(votes=None)),
    ),
)
MemoStatus = bands(
    "text",
    "Status",
    (
        ("pending", "Pending", Q(text="pending")),
        ("written", "Written", ~Q(text__in=["pending", ""]) & Q(text__isnull=False)),
        ("empty", "Empty", Q(text=None) | Q(text="")),
    ),
)
HAS_TAB = Q(content__isnull=False) & ~Q(content="")
HAS_SPOTIFY = Q(spotify_ID__isnull=False) & ~Q(spotify_ID="")
HasTab = yes_no("Has tab", "has_tab", HAS_TAB)
HasSpotify = yes_no("Has Spotify ID", "has_spotify", HAS_SPOTIFY)
HasProfile = yes_no(
    "Has profile",
    "has_profile",
    Exists(UserProfile.objects.filter(user_id=OuterRef("pk"))),
)
CatalogMatch = yes_no(
    "Exact catalog match",
    "matched",
    Exists(Song.objects.filter(artist=OuterRef("artist"), title=OuterRef("title"))),
)
HasPosition = yes_no(
    "Saved position exists",
    "valid_position",
    Exists(
        SongEntry.objects.filter(
            songbook_id=OuterRef("songbook_id"),
            song__deleted=None,
            position=OuterRef("current_song_position"),
        )
    ),
)
HasLikes = yes_no("Has likes", "liked", Q(like_count__gt=0))
HasEntries = yes_no("Has songs", "populated", Q(entry_count__gt=0))
HasOwner = yes_no("Has owner", "owned", Q(has_owner=True))
HasRequester = yes_no("Has requester", "requested", Q(requested_by__isnull=False))
HasPlayTime = yes_no("Has play time", "timed", Q(play_time__isnull=False))
NeverLoggedIn = yes_no("Never logged in", "never", Q(last_login=None))


class Archive(admin.SimpleListFilter):
    title = "Record status"
    parameter_name = "archive"

    def lookups(self, request, model_admin):
        return (("deleted", "Archived only"), ("all", "Active and archived"))

    def choices(self, changelist):
        for index, choice in enumerate(super().choices(changelist)):
            if not index:
                choice["display"] = "Active only"
            yield choice

    def queryset(self, request, queryset):
        if self.value() == "all":
            return queryset
        return queryset.filter(deleted__isnull=self.value() != "deleted")


def exact_id(field, label):
    """Keep drill-down links visible and editable without enumerating the table."""

    class RelatedID(admin.SimpleListFilter):
        title = label
        parameter_name = field + "__id__exact"
        template = "admin/exact_id.html"

        def has_output(self):
            return True

        def lookups(self, request, model_admin):
            return ()

        def queryset(self, request, queryset):
            value = self.value()
            if not value:
                return queryset
            if not value.isdecimal() or len(value) > 19 or int(value) > 2**63 - 1:
                return queryset.none()
            return queryset.filter(**{self.parameter_name: int(value)})

    return RelatedID


BookID = exact_id("songbook", "Songbook ID")
SongID = exact_id("song", "Song ID")
UserID = exact_id("user", "User ID")
RequesterID = exact_id("requested_by", "Requester ID")
LikedSongID = exact_id("song_entry__song", "Song ID")
LikedBookID = exact_id("song_entry__songbook", "Songbook ID")
EntryID = exact_id("song_entry", "Entry ID")
