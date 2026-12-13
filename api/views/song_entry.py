from django.db import transaction
from django.db.models import Max

from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response

from api.broadcast import broadcast_songbook_update
from api.models import Membership, Song, Songbook, SongEntry
from api.serializers.song_entry import SongEntrySerializer
from api.views.custom_exceptions import ConflictingStates, DuplicateValue
from sing_along.utils.tabs import ServerNotAvailable, TabScraper


class OnlyAllowSongbookParticipantsToModify(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        try:
            obj.songbook.membership_set.get(user=request.user)
        except:
            return False

        return True


class SongEntryViewSet(
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """
    API endpoint that allows all standard interactions with SongEntries.
    """

    queryset = SongEntry.objects.all()
    serializer_class = SongEntrySerializer
    permission_classes = [OnlyAllowSongbookParticipantsToModify]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        queryset = self.get_queryset()

        song = None
        songbook = None
        try:
            song = Song.objects.get(pk=serializer.validated_data["song_id"])
            songbook = Songbook.objects.prefetch_related("song_entries").get(
                pk=serializer.validated_data["songbook_id"]
            )
        except (Song.DoesNotExist, Songbook.DoesNotExist) as e:
            raise NotFound("No such song and/or songbook")

        try:
            songbook.membership_set.get(user=request.user)
        except:
            raise NotFound("No such song and/or songbook")

        if (
            songbook.max_active_songs is not None
            and songbook.get_total_song_count() >= songbook.max_active_songs
        ):
            raise ConflictingStates("Max songs reached")

        try:
            queryset.get(
                songbook_id=songbook.pk,
                song_id=song.pk,
            )
        except SongEntry.DoesNotExist:
            # This is the happy path, if the songbook already exists
            # we'll throw an error
            pass
        else:
            raise DuplicateValue("That song entry already exists")

        if song.content is None or song.content == "":
            tab_scraper = TabScraper()
            try:
                tab = tab_scraper.load_tab_from_url(song.url)
            except ServerNotAvailable:
                return Response(
                    {"detail": "Tab source is currently unavailable"},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            if tab is None:
                return Response(status=status.HTTP_404_NOT_FOUND)
            song.content = tab["content"]
            song.save()

        self.perform_create(serializer)
        broadcast_songbook_update(songbook.session_key)
        headers = self.get_success_headers(serializer.data)
        return Response(
            serializer.data, status=status.HTTP_201_CREATED, headers=headers
        )

    @transaction.atomic
    def perform_create(self, serializer):
        songbook_id = serializer.validated_data["songbook_id"]
        Songbook.objects.select_for_update().get(pk=songbook_id)
        max_pos = (
            SongEntry.objects.filter(songbook_id=songbook_id).aggregate(
                m=Max("position")
            )["m"]
            or 0
        )
        serializer.save(requested_by=self.request.user, position=max_pos + 1)

    @transaction.atomic
    def perform_destroy(self, instance):
        songbook = Songbook.objects.select_for_update().get(pk=instance.songbook_id)
        current = songbook.get_current_song_entry()
        deleted_id = instance.pk
        session_key = songbook.session_key
        super().perform_destroy(instance)

        # Renumber remaining entries to keep positions contiguous.
        remaining = list(songbook.song_entries.order_by("position"))
        for idx, entry in enumerate(remaining, start=1):
            if entry.position != idx:
                entry.position = idx
        SongEntry.objects.bulk_update(remaining, ["position"])

        if current and not songbook.is_noodle_mode:
            # Keep the same entry, or take its successor (predecessor at the end).
            if current.pk == deleted_id:
                target = (
                    remaining[min(current.position, len(remaining)) - 1]
                    if remaining
                    else None
                )
            else:
                target = next(entry for entry in remaining if entry.pk == current.pk)
            if (
                not target
                or target.pk != current.pk
                or target.position != current.position
            ):
                songbook.record_navigation(current, target, "delete")
                songbook.save()

        transaction.on_commit(lambda: broadcast_songbook_update(session_key))

    @action(methods=["put", "delete"], detail=True, url_path="like", url_name="like")
    def like(self, request, pk):
        user = request.user
        instance = self.get_object()

        if request.method == "PUT":
            instance.likes.add(user)
            broadcast_songbook_update(instance.songbook.session_key)
            return Response(status=status.HTTP_201_CREATED)
        elif request.method == "DELETE":
            instance.likes.remove(user)
            broadcast_songbook_update(instance.songbook.session_key)
            return Response(status=status.HTTP_202_ACCEPTED)

        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)
