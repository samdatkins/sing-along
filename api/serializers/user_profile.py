from io import BytesIO

from django.db import transaction
from PIL import Image, ImageOps
from rest_framework import serializers

from api.models import Avatar, UserProfile


class UserProfileSerializer(serializers.ModelSerializer):
    photo = serializers.FileField(write_only=True, required=False)
    remove_photo = serializers.BooleanField(write_only=True, required=False)

    class Meta:
        model = UserProfile
        fields = [
            "display_name",
            "photo",
            "remove_photo",
            "is_showing_chords",
            "columns_to_display",
            "is_day_mode",
        ]

    def validate_photo(self, upload):
        if upload.size > 5 * 1024 * 1024:
            raise serializers.ValidationError("Choose a photo under 5 MB.")
        try:
            with Image.open(upload, formats=["JPEG", "PNG", "WEBP"]) as image:
                if image.width * image.height > 20_000_000:
                    raise serializers.ValidationError("Choose a smaller image.")
                thumb = ImageOps.fit(
                    ImageOps.exif_transpose(image).convert("RGB"), (256, 256)
                )
                thumb.info.clear()
                output = BytesIO()
                thumb.save(output, "WEBP", quality=82)
        except (Image.DecompressionBombError, OSError, ValueError, SyntaxError):
            raise serializers.ValidationError("Choose a valid JPEG, PNG or WebP photo.")
        if output.tell() > 64 * 1024:
            raise serializers.ValidationError("Choose a simpler photo.")
        return output.getvalue()

    @transaction.atomic
    def update(self, instance, validated_data):
        profile = UserProfile.objects.select_for_update().get(pk=instance.pk)
        photo = validated_data.pop("photo", None)
        remove = validated_data.pop("remove_photo", False)
        old = profile.avatar_id
        if photo or remove:
            profile.avatar = Avatar.objects.create(image=photo) if photo else None
        profile = super().update(profile, validated_data)
        if old and old != profile.avatar_id:
            Avatar.objects.filter(pk=old).delete()
        return profile
