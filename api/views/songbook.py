import logging

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Prefetch, Q
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from api.broadcast import broadcast_songbook_update
from api.models import Membership, Song, Songbook, SongbookUserPosition, SongEntry, SongMemo
from api.serializers.songbook import (
    AdvanceSerializer,
    SongbookDetailSerializer,
    SongbookListSerializer,
    SongbookSerializer,
)
from api.serializers.user import PublicUserSerializer


class OnlyAllowSongbookOwnersToModify(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        if view.action == "retrieve":
            return True

        try:
            membership = obj.membership_set.get(user=request.user)
        except:
            return False

        if request.method in permissions.SAFE_METHODS:
            return True

        if obj.is_noodle_mode and view.action in (
            "next_song",
            "previous_song",
            "partial_update",
        ):
            return True

        if membership.type != Membership.MemberType.OWNER.value:
            return False

        return True


class SongbookViewSet(
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.ListModelMixin,
    viewsets.GenericViewSet,
):
    """
    API endpoint that allows all standard interactions with Songbooks except deletes.
    """

    queryset = Songbook.objects.all().order_by("-updated_at")
    lookup_field = "session_key"
    permission_classes = [OnlyAllowSongbookOwnersToModify]

    def get_queryset(self):
        if self.action == "retrieve":
            # Don't filter for retrieve, users get access to all songbooks
            # when retrieving (since session key is the password)
            return (
                self.queryset.prefetch_related(
                    Prefetch(
                        "song_entries",
                        queryset=SongEntry.objects.order_by("position").select_related("song"),
                    )
                )
                .prefetch_related("membership_set__user__userprofile", "membership_set__user__social_auth")
                .all()
            )

        queryset = self.queryset.filter(members__id=self.request.user.id)

        # Lock before prefetching entries so concurrent requests see the
        # committed playback version and matching song order.
        if self.action in (
            "update",
            "partial_update",
            "next_song",
            "previous_song",
            "reorder",
        ):
            queryset = queryset.select_for_update(of=("self",))

        if self.action == "songbook_details":
            return queryset.prefetch_related(
                Prefetch(
                    "song_entries",
                    queryset=SongEntry.objects.order_by("position").prefetch_related(
                        Prefetch(
                            "song",
                            queryset=Song.objects.prefetch_related(
                                Prefetch(
                                    "song_memos",
                                    queryset=SongMemo.objects.filter(
                                        user=self.request.user
                                    ),  # Filter by the request user
                                    to_attr="filtered_memos",  # Store in a custom attribute
                                )
                            ),
                        ),
                    ),
                )
            ).all()

        queryset = queryset.prefetch_related("song_entries").prefetch_related(
            Prefetch("membership_set__user", queryset=get_user_model().objects.select_related("userprofile")),
            "membership_set__user__social_auth"
        )

        return queryset

    def get_serializer_class(self):
        if self.action == "retrieve":
            return SongbookSerializer
        return SongbookListSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()

        # Check if the request path contains "details"
        request = self.request
        context["include_song_memos"] = "details" in request.get_full_path()

        return context

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        self._check_and_add_membership(instance, request.user)
        instance.save(update_fields=["updated_at"])
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def _get_or_create_user_position(self, songbook, user):
        """For noodle-mode songbooks, return the user's position row, creating
        it from the songbook's current_song_position if it doesn't exist yet.
        Returns None for non-noodle songbooks."""
        if not songbook.is_noodle_mode:
            return None
        pos, _ = SongbookUserPosition.objects.get_or_create(
            songbook=songbook,
            user=user,
            defaults={"current_song_position": songbook.current_song_position},
        )
        return pos

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        instance = serializer.instance
        mode = serializer.validated_data.get("is_noodle_mode", instance.is_noodle_mode)
        if mode != instance.is_noodle_mode:
            instance.invalidate_playback()
        if instance.is_noodle_mode:
            song_pos = serializer.validated_data.pop("current_song_position", None)
            if song_pos is not None:
                SongbookUserPosition.objects.update_or_create(
                    songbook=instance,
                    user=self.request.user,
                    defaults={"current_song_position": song_pos},
                )
        elif "current_song_position" in serializer.validated_data:
            position = serializer.validated_data.pop("current_song_position")
            instance.record_navigation(
                instance.get_current_song_entry(),
                instance.get_current_song_entry(position_override=position),
                "manual",
            )
        serializer.save()
        transaction.on_commit(lambda: broadcast_songbook_update(instance.session_key))

    @action(methods=["patch"], detail=True, url_path="next-song", url_name="next-song")
    @transaction.atomic
    def next_song(self, request, session_key=None):
        instance = self.get_object()
        user_pos = self._get_or_create_user_position(instance, request.user)
        pos_override = user_pos.current_song_position if user_pos else None

        if not user_pos:
            guard = AdvanceSerializer(data=request.data)
            guard.is_valid(raise_exception=True)
            current = instance.get_current_song_entry()
            if (
                not current
                or current.pk != guard.validated_data["expected_song_entry_id"]
                or instance.playback_version != guard.validated_data["playback_version"]
            ):
                logging.getLogger("api.playback").info(
                    "book=%s stale timer version=%s current=%s",
                    instance.pk,
                    guard.validated_data["playback_version"],
                    instance.playback_version,
                )
                return Response({"reason": "stale"}, status=status.HTTP_409_CONFLICT)

        next_song_entry = instance.get_next_song_entry(position_override=pos_override)
        if next_song_entry is None:
            return Response({"reason": "end"}, status=status.HTTP_409_CONFLICT)

        if user_pos:
            user_pos.current_song_position = next_song_entry.position
            user_pos.save(update_fields=["current_song_position", "updated_at"])
        else:
            instance.record_navigation(current, next_song_entry, "timer")
            instance.save()

        transaction.on_commit(lambda: broadcast_songbook_update(instance.session_key))
        return Response(status=status.HTTP_200_OK)

    @action(
        methods=["patch"],
        detail=True,
        url_path="previous-song",
        url_name="previous-song",
    )
    @transaction.atomic
    def previous_song(self, request, session_key=None):
        instance = self.get_object()
        user_pos = self._get_or_create_user_position(instance, request.user)
        pos_override = user_pos.current_song_position if user_pos else None

        previous_song_entry = instance.get_previous_song_entry(
            position_override=pos_override
        )
        if previous_song_entry is None:
            return Response(status=status.HTTP_409_CONFLICT)

        if user_pos:
            user_pos.current_song_position = previous_song_entry.position
            user_pos.save(update_fields=["current_song_position", "updated_at"])
        else:
            instance.record_navigation(
                instance.get_current_song_entry(), previous_song_entry, "previous"
            )
            instance.save()

        transaction.on_commit(lambda: broadcast_songbook_update(instance.session_key))
        return Response(status=status.HTTP_200_OK)

    @action(methods=["post"], detail=True, url_path="reorder", url_name="reorder")
    @transaction.atomic
    def reorder(self, request, session_key=None):
        instance = self.get_object()
        entry_ids = request.data.get("entry_ids", [])

        entries = {e.id: e for e in instance.song_entries.all()}
        if len(entry_ids) != len(entries) or set(entry_ids) != set(entries):
            return Response(
                {"detail": "entry_ids must contain exactly the songbook's entry IDs."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        current = instance.get_current_song_entry()
        SongEntry.renumber(entries[entry_id] for entry_id in entry_ids)
        if current and not instance.is_noodle_mode:
            instance.record_navigation(current, entries[current.pk], "reorder")
            instance.save()

        transaction.on_commit(lambda: broadcast_songbook_update(instance.session_key))
        return Response(status=status.HTTP_200_OK)

    @action(
        methods=["get"],
        detail=True,
        url_path="details",
        url_name="details",
    )
    def songbook_details(self, request, session_key=None):
        instance = self.get_object()

        return Response(
            status=status.HTTP_200_OK,
            data=SongbookDetailSerializer(
                instance, context=self.get_serializer_context()
            ).data,
        )

    @action(
        methods=["get"],
        detail=True,
        url_path="stats",
        url_name="stats",
    )
    def songbook_stats(self, request, session_key=None):
        instance = self.get_object()

        user_ids_with_counts = (
            instance.song_entries.values("requested_by")
            .annotate(count=Count("id", distinct=True))
            .filter(~Q(requested_by=None))
            .values_list("requested_by", "count")
            .order_by("-count")
        )

        user_ids = [user_id for user_id, _ in user_ids_with_counts]
        users_list = list(
            get_user_model()
            .objects.filter(pk__in=user_ids)
            .select_related("userprofile")
            .prefetch_related("social_auth")
        )
        users_with_counts = [
            {
                "user": [user for user in users_list if user.id == user_id][0],
                "count": count,
            }
            for user_id, count in user_ids_with_counts
        ]

        return Response(
            status=status.HTTP_200_OK,
            data=[
                {
                    "user": PublicUserSerializer(user_and_count["user"]).data,
                    "songs_requested": user_and_count["count"],
                }
                for user_and_count in users_with_counts
            ],
        )

    def perform_create(self, serializer):
        songbook = serializer.save()
        Membership.objects.create(
            songbook=songbook,
            user=self.request.user,
            type=Membership.MemberType.OWNER.value,
        )

    def _check_and_add_membership(self, instance, user):
        try:
            instance.membership_set.get(user=user)
        except:
            Membership.objects.create(
                songbook=instance,
                user=self.request.user,
                type=Membership.MemberType.PARTICIPANT.value,
            )
