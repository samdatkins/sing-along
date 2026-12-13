from django.contrib.auth import get_user_model
from rest_framework import generics

from api.models import UserProfile
from api.serializers.user import UserSerializer


class UserView(generics.RetrieveUpdateAPIView):
    queryset = get_user_model().objects.select_related("userprofile")
    serializer_class = UserSerializer

    def get_object(self):
        user = self.get_queryset().get(pk=self.request.user.pk)
        if not hasattr(user, "userprofile"):
            user.userprofile, _ = UserProfile.objects.get_or_create(user=user)
        return user
