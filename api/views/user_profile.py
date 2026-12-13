from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import generics

from api.broadcast import broadcast_songbook_update
from api.models import Membership, UserProfile
from api.serializers.user_profile import UserProfileSerializer


class UserProfileView(generics.RetrieveUpdateAPIView):
    """
    API endpoint that allows all standard interactions with User Profiles.
    """

    queryset = UserProfile.objects.all()
    serializer_class = UserProfileSerializer

    def get_object(self):
        profile, _ = UserProfile.objects.get_or_create(user=self.request.user)
        return profile

    def perform_update(self, serializer):
        profile = serializer.save()
        if {"display_name", "photo", "remove_photo"} & serializer.validated_data.keys():
            keys = Membership.objects.filter(
                user=profile.user,
                last_seen__gte=timezone.now() - timedelta(minutes=2),
                songbook__deleted=None,
            ).values_list("songbook__session_key", flat=True)
            for key in keys:
                transaction.on_commit(
                    lambda key=key: broadcast_songbook_update(key), robust=True
                )
