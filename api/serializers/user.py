from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import serializers

from api.serializers.user_profile import UserProfileSerializer
from api.serializers.user_social_auth import UserSocialAuthSerializer


class IdentitySerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(
        source="userprofile.display_name", default="", read_only=True
    )
    avatar_url = serializers.SerializerMethodField()

    def get_avatar_url(self, obj):
        profile = getattr(obj, "userprofile", None)
        if profile and profile.avatar_id:
            return reverse("avatar", args=[profile.avatar_id])


class UserSerializer(IdentitySerializer):
    social_auth = UserSocialAuthSerializer(many=True)
    userprofile = UserProfileSerializer()

    class Meta:
        model = get_user_model()
        fields = [
            "id",
            "display_name",
            "avatar_url",
            "first_name",
            "last_name",
            "email",
            "is_staff",
            "social_auth",
            "last_login",
            "date_joined",
            "userprofile",
        ]


class PublicUserSerializer(IdentitySerializer):
    social_auth = UserSocialAuthSerializer(many=True)
    last_initial = serializers.SerializerMethodField()

    class Meta:
        model = get_user_model()
        fields = [
            "id",
            "display_name",
            "avatar_url",
            "first_name",
            "last_initial",
            "social_auth",
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if data["display_name"]:
            data["first_name"] = data["display_name"]
            data["last_initial"] = ""
        if data["avatar_url"]:
            data["social_auth"] = []
        return data

    def get_last_initial(self, obj):
        return obj.last_name[0:1]
