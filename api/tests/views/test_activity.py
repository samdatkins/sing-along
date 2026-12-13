from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient, APITestCase

from api.models import Avatar, Like, Membership, Songbook, UserProfile
from api.tests.factories.song_entry import SongEntryFactory
from api.tests.factories.user import UserFactory


class ProfileTests(APITestCase):
    def setUp(self):
        self.me = UserFactory()
        self.other = UserFactory()
        self.book = Songbook.objects.create(title="Friday")
        self.member = Membership.objects.create(user=self.me, songbook=self.book)
        self.client.force_authenticate(self.me)

    @override_settings(CSRF_TRUSTED_ORIGINS=["http://localhost:3000"])
    def test_profile_patch_requires_cookie_header_and_trusted_origin(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.me)
        client.get("/api/users/")
        token = client.cookies["csrftoken"].value

        def save(origin, **headers):
            return client.patch(
                "/api/user_profiles/",
                {"display_name": "Drew"},
                format="multipart",
                HTTP_HOST="localhost:8080",
                HTTP_ORIGIN=origin,
                **headers,
            )

        self.assertEqual(save("http://localhost:3000").status_code, 403)
        self.assertEqual(
            save("https://untrusted.example", HTTP_X_CSRFTOKEN=token).status_code, 403
        )
        response = save("http://localhost:3000", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["display_name"], "Drew")

    def test_photo_and_name(self):
        buf = BytesIO()
        Image.new("RGB", (400, 300), "orange").save(buf, "PNG")
        upload = SimpleUploadedFile("photo.png", buf.getvalue(), "image/png")
        response = self.client.patch(
            "/api/user_profiles/", {"display_name": " Drew ", "photo": upload}
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["display_name"], "Drew")
        url = self.client.get("/api/users/").data["avatar_url"]
        photo = self.client.get(url)
        self.assertEqual(photo["Content-Type"], "image/webp")
        self.assertEqual(Image.open(BytesIO(photo.content)).size, (256, 256))
        self.assertLessEqual(len(photo.content), 65536)
        replacement = SimpleUploadedFile("next.png", buf.getvalue(), "image/png")
        self.client.patch("/api/user_profiles/", {"photo": replacement})
        self.assertEqual(Avatar.objects.count(), 1)
        self.assertEqual(self.client.get(url).status_code, 404)
        url = self.client.get("/api/users/").data["avatar_url"]
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(url).status_code, (401, 403))
        self.client.force_authenticate(self.me)
        self.client.patch("/api/user_profiles/", {"remove_photo": True}, format="json")
        self.assertFalse(Avatar.objects.exists())

    def test_invalid_upload(self):
        bad = SimpleUploadedFile("fake.png", b"not an image", "image/png")
        self.assertEqual(
            self.client.patch("/api/user_profiles/", {"photo": bad}).status_code, 400
        )
        self.assertFalse(Avatar.objects.exists())

    def test_live_requester_only(self):
        UserProfile.objects.create(user=self.other, display_name="DJ")
        for position in [1, 2]:
            SongEntryFactory(
                songbook=self.book, requested_by=self.other, position=position
            )
        data = self.client.get(f"/api/songbooks/{self.book.session_key}/").data
        requester = data["current_song_entry"]["requester"]
        self.assertEqual(requester["display_name"], "DJ")
        self.assertNotIn("email", requester)
        self.assertIsNone(data["song_catalog"][1]["requested_by_id"])
        self.assertNotIn("requester", data["song_catalog"][1])

    def test_stats_exclude_self_hearts_and_noodle_mode(self):
        entry = SongEntryFactory(songbook=self.book, requested_by=self.me, position=1)
        Like.objects.create(user=self.me, song_entry=entry)
        Like.objects.create(user=self.other, song_entry=entry)
        SongEntryFactory(songbook=self.book, requested_by=self.me, position=2)
        noodle = Songbook.objects.create(title="Practice", is_noodle_mode=True)
        Membership.objects.create(
            user=self.me, songbook=noodle, type="OW", active_seconds=98
        )
        SongEntryFactory(songbook=noodle, requested_by=self.me)
        data = self.client.get("/api/user_profiles/stats/").data
        self.assertEqual(
            (data["requests"], data["record"], data["requested_sessions"]), (2, 2, 1)
        )
        self.assertEqual(
            (data["received"], data["best"], data["crowd"][0]["count"]), (1, 1, 1)
        )
        self.assertEqual(data["top_likes"][0]["title"], entry.song.title)
        self.assertEqual(data["books"], 1)
        self.assertEqual(data["favorites"][0]["seconds"], 98)
        self.assertEqual(data["minutes"], 0)
        self.client.force_authenticate(self.other)
        self.assertEqual(
            self.client.get("/api/user_profiles/stats/").data["requests"], 0
        )

    def test_heartbeat_gaps_restarts_and_permissions(self):
        url = f"/api/attendance/{self.book.session_key}/"
        now = timezone.now()
        for seconds in [0, 15, 15, 30, 100, 110, 125]:
            with patch(
                "api.views.activity.timezone.now",
                return_value=now + timedelta(seconds=seconds),
            ):
                self.assertEqual(
                    self.client.post(
                        url, {"start": seconds == 110}, format="json"
                    ).status_code,
                    204,
                )
        self.member.refresh_from_db()
        self.assertEqual(self.member.active_seconds, 45)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(url).status_code, 404)

    def test_sign_in_preserves_direct_links(self):
        self.assertContains(self.client.get("/sign-in/"), 'id="code"')
        self.assertContains(
            self.client.get("/sign-in/?next=/live/ABCD/"), 'value="/live/ABCD/"'
        )

    def test_songbook_recency_is_personal(self):
        self.book.is_noodle_mode = True
        self.book.save()
        Membership.objects.create(
            user=self.other, songbook=self.book, last_seen=timezone.now()
        )

        def last_used():
            return self.client.get("/api/songbooks/").data["results"][0]["last_used_at"]

        self.assertEqual(last_used(), self.member.created_at)
        self.member.last_seen = timezone.now() - timedelta(minutes=5)
        self.member.save()
        self.assertEqual(last_used(), self.member.last_seen)

    def test_live_window_and_membership_on_home_page(self):
        now = timezone.now()
        self.book.created_at = now - timedelta(hours=3, minutes=59)
        self.book.save()
        self.assertTrue(
            self.client.get("/api/songbooks/").data["results"][0]["is_active"]
        )
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get("/api/songbooks/").data["results"], [])

        self.book.created_at = now - timedelta(hours=4)
        self.assertFalse(self.book.is_active)
        self.book.last_nav_action_taken_at = now - timedelta(minutes=29)
        self.assertTrue(self.book.is_active)
        self.book.last_nav_action_taken_at = now - timedelta(minutes=30)
        self.assertFalse(self.book.is_active)

    def test_opening_history_does_not_make_a_session_live(self):
        self.book.created_at = timezone.now() - timedelta(days=1)
        self.book.save()
        self.client.get(f"/api/songbooks/{self.book.session_key}/")
        self.assertFalse(
            self.client.get("/api/songbooks/").data["results"][0]["is_active"]
        )
        self.book.last_nav_action_taken_at = timezone.now()
        self.book.save()
        self.assertTrue(
            self.client.get("/api/songbooks/").data["results"][0]["is_active"]
        )
