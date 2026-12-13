from django.db import transaction
from django.db.models import Count, Max, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from api.models import Avatar, Like, Membership, SongEntry


@api_view(["GET"])
def avatar(request, pk):
    photo = get_object_or_404(
        Avatar, pk=pk, userprofile__isnull=False, userprofile__deleted=None
    )
    response = HttpResponse(bytes(photo.image), content_type="image/webp")
    response["Cache-Control"] = "private, max-age=86400"
    return response


@api_view(["POST"])
@transaction.atomic
def attendance(request, key):
    membership = get_object_or_404(
        Membership.objects.select_related("songbook").select_for_update(of=("self",)),
        user=request.user,
        songbook__session_key=key,
        songbook__deleted=None,
    )
    now = timezone.now()
    if not membership.songbook.is_noodle_mode and not membership.songbook.is_active:
        return Response(status=204)
    # Only credit consecutive visible-page heartbeats. Locking prevents two
    # tabs from independently crediting the same interval.
    if membership.last_seen and not request.data.get("start"):
        seconds = (now - membership.last_seen).total_seconds()
        if 0 < seconds <= 45:
            membership.active_seconds += round(seconds)
    membership.last_seen = now
    membership.save(update_fields=["active_seconds", "last_seen"])
    return Response(status=204)


def top_songs(query, prefix=""):
    title = prefix + "song__title"
    artist = prefix + "song__artist"
    rows = (
        query.values(title, artist)
        .annotate(count=Count("pk"))
        .order_by("-count", title, artist)
    )
    return [
        dict(title=row[title], artist=row[artist], count=row["count"])
        for row in rows[:5]
    ]


@api_view(["GET"])
def stats(request):
    user = request.user
    memberships = Membership.objects.filter(user=user, songbook__deleted=None)
    sessions = memberships.filter(songbook__is_noodle_mode=False)
    books = memberships.filter(songbook__is_noodle_mode=True)
    entries = SongEntry.objects.filter(
        songbook__deleted=None, songbook__is_noodle_mode=False, song__deleted=None
    )
    requests = entries.filter(requested_by=user)
    by_session = (
        requests.values("songbook_id")
        .annotate(count=Count("pk"))
        .aggregate(record=Max("count"), total=Count("songbook_id"))
    )
    received = Like.objects.filter(song_entry__in=requests).exclude(user=user)
    given = Like.objects.filter(user=user, song_entry__in=entries)
    first = (
        requests.order_by("created_at", "pk")
        .values("song__title", "song__artist")
        .first()
    )
    artist = (
        requests.values("song__artist")
        .annotate(count=Count("pk"))
        .order_by("-count", "song__artist")
        .first()
    )
    favorites = (
        books.filter(active_seconds__gt=0)
        .select_related("songbook")
        .order_by("-active_seconds", "pk")[:5]
    )
    return Response(
        {
            "sessions": sessions.count(),
            "requests": requests.count(),
            "received": received.count(),
            "record": by_session["record"] or 0,
            "requested_sessions": by_session["total"],
            "minutes": (sessions.aggregate(total=Sum("active_seconds"))["total"] or 0)
            // 60,
            "books": books.filter(type=Membership.MemberType.OWNER).count(),
            "top_requests": top_songs(requests),
            "top_likes": top_songs(given, "song_entry__"),
            "crowd": top_songs(received, "song_entry__"),
            "best": received.values("song_entry")
            .annotate(count=Count("pk"))
            .order_by("-count")
            .values_list("count", flat=True)
            .first()
            or 0,
            "artist": artist and artist["song__artist"],
            "first": first and f"{first['song__title']} · {first['song__artist']}",
            "favorites": [
                dict(
                    title=m.songbook.title,
                    key=m.songbook.session_key,
                    seconds=m.active_seconds,
                )
                for m in favorites
            ],
        }
    )
