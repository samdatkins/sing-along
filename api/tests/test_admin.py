from datetime import timedelta
from unittest.mock import patch

from django.contrib import admin
from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import Group, Permission, User
from django.core.exceptions import ValidationError
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from social_django.models import Association, Nonce, UserSocialAuth

from api.admin_import import fetch_source
from api.models import (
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


def url(model, action="changelist", *args):
    return reverse(
        f"admin:{model._meta.app_label}_{model._meta.model_name}_{action}", args=args
    )


@override_settings(
    STORAGES={
        "staticfiles": {
            "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
        },
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    }
)
class AdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.root = User.objects.create_superuser(username="operator")
        cls.user = User.objects.create_user(username="singer", email="test@example.com")
        cls.book = Songbook.objects.create(session_key="BAND", title="Repeat")
        cls.member = Membership.objects.create(
            songbook=cls.book, user=cls.user, type="OW"
        )
        cls.entries = []
        for i, title in enumerate(("C", "A", "B"), 1):
            song = Song.objects.create(
                artist="Artist",
                title=title,
                url=f"https://tabs.ultimate-guitar.com/tab/{title}",
            )
            cls.entries.append(
                SongEntry.objects.create(
                    songbook=cls.book, song=song, position=i, requested_by=cls.user
                )
            )
        cls.entry = cls.entries[0]
        cls.song = cls.entry.song
        cls.like = Like.objects.create(song_entry=cls.entry, user=cls.user)
        Like.objects.create(song_entry=cls.entries[1], user=cls.root)
        Like.objects.create(song_entry=cls.entry, user=cls.root)
        cls.memo = SongMemo.objects.create(user=cls.user, song=cls.song, text="pending")
        cls.position = SongbookUserPosition.objects.create(
            user=cls.user, songbook=cls.book, current_song_position=5
        )
        cls.profile = UserProfile.objects.create(
            user=cls.user, token="never-render-this"
        )
        cls.wish = WishlistSong.objects.create(
            artist="Artist", title="B", user=cls.user
        )
        cls.identity = UserSocialAuth.objects.create(
            user=cls.user,
            provider="auth0",
            uid="unique-uid",
            extra_data={"token": "never-render-this"},
        )

    def setUp(self):
        self.client.force_login(self.root)

    def rows(self, model, **params):
        r = self.client.get(url(model), params)
        self.assertEqual(r.status_code, 200, r.get("Location"))
        return list(r.context["cl"].result_list)

    def sort(self, model, column, descending=False, **params):
        cl = self.client.get(url(model)).context["cl"]
        order = ("-" if descending else "") + str(cl.list_display.index(column))
        return self.rows(model, o=order, **params)

    def staff(self, *codes):
        staff = User.objects.create_user(username="staff", is_staff=True)
        staff.user_permissions.set(Permission.objects.filter(codename__in=codes))
        self.client.force_login(staff)
        return staff

    def test_screens_dates_search_and_links(self):
        for obj in [
            self.book,
            self.song,
            self.entry,
            self.memo,
            self.member,
            self.like,
            self.wish,
            self.profile,
            self.position,
            self.user,
            self.identity,
        ]:
            with self.subTest(model=type(obj)):
                model = type(obj)
                self.assertEqual(self.rows(model, q=f"#{obj.pk}"), [obj])
                response = self.client.get(url(model, "change", obj.pk))
                self.assertEqual(response.status_code, 200)
                self.assertNotContains(response, "never-render-this")
                if model._meta.app_label == "api":
                    self.assertContains(response, "Created (UTC)")
                    self.assertContains(response, "Updated (UTC)")
                    self.assertContains(
                        response, obj.created_at.strftime("%Y-%m-%d %H:%M:%S")
                    )
                    self.assertIn(
                        obj,
                        self.rows(
                            model,
                            created_at__year=obj.created_at.year,
                            updated_at__gte="2000-01-01T00:00:00Z",
                        ),
                    )
                for link, _ in response.context.get("related_lists", []):
                    linked = self.client.get(link)
                    self.assertEqual(linked.status_code, 200, link)
                    self.assertGreater(linked.context["cl"].result_count, 0, link)

    def test_defaults_and_filters(self):
        self.assertEqual([s.title for s in self.rows(Song)], ["A", "B", "C"])
        self.assertEqual(self.rows(SongEntry), self.entries)
        self.assertEqual(
            self.rows(SongEntry, q="BAND singer", liked="yes"), self.entries[:2]
        )
        self.assertEqual(
            self.rows(SongEntry, requested="yes", timed="no"), self.entries
        )
        self.assertEqual(self.rows(Membership, type__exact="OW"), [self.member])
        self.assertEqual(
            self.rows(SongbookUserPosition, valid_position="no"), [self.position]
        )
        self.assertEqual(
            self.rows(Songbook, q="singer", owned="yes", populated="yes"), [self.book]
        )
        self.assertEqual(self.rows(WishlistSong, matched="yes"), [self.wish])
        self.assertEqual(self.rows(User, never="yes", has_profile="yes"), [self.user])
        self.assertEqual(self.rows(UserSocialAuth, q="unique-uid"), [self.identity])
        self.assertFalse(admin.site.is_registered(Nonce))
        self.assertFalse(admin.site.is_registered(Association))
        self.song.transpose = 0
        self.song.rating = 4
        self.song.votes = 10
        self.song.content = ""
        self.song.spotify_ID = "spotify-code"
        self.song.save()
        self.assertEqual(
            self.rows(
                Song,
                q="spotify-code",
                has_tab="no",
                has_spotify="yes",
                votes_band="mid",
                rating_band="high",
            ),
            [self.song],
        )
        for desc in (True, False):
            self.assertEqual(self.sort(Song, "transpose", desc)[0], self.song)
            self.assertEqual(self.sort(User, "last_login", desc)[-1], self.user)

    def test_memo_queue(self):
        another = SongMemo.objects.create(
            song=self.entries[1].song, user=self.user, text="pending"
        )
        written = SongMemo.objects.create(
            song=self.entries[2].song, user=self.user, text="Try a bridge"
        )
        empty = SongMemo.objects.create(song=self.song, user=self.root, text=None)
        self.assertEqual(self.rows(SongMemo), [self.memo, another, empty, written])
        self.assertEqual(self.rows(SongMemo, text_band="pending"), [self.memo, another])
        self.assertEqual(
            self.rows(SongMemo, text_band="written", q="bridge"), [written]
        )
        self.assertEqual(self.rows(SongMemo, text_band="empty"), [empty])

    def test_like_order_pagination_and_query_growth(self):
        self.assertEqual(self.sort(SongEntry, "num_likes", True), self.entries)
        self.assertEqual(self.sort(SongEntry, "num_likes"), self.entries[::-1])
        with patch.object(admin.site.get_model_admin(SongEntry), "list_per_page", 2):
            self.assertEqual(
                self.sort(SongEntry, "num_likes", True, p=2), [self.entries[2]]
            )
        with CaptureQueriesContext(connection) as small:
            self.rows(SongEntry)
        other = Songbook.objects.create(title=self.book.title, session_key="NEXT")
        for entry in self.entries:
            SongEntry.objects.create(
                song=entry.song, songbook=other, position=entry.position
            )
        with CaptureQueriesContext(connection) as large:
            self.assertEqual(len(self.rows(SongEntry)), 6)
        self.assertEqual(len(small), len(large))
        self.assertEqual(
            self.rows(SongEntry, songbook__id__exact=self.book.pk), self.entries
        )
        Membership.objects.create(user=self.root, songbook=self.book)
        book = self.rows(Songbook, owned="yes")[0]
        self.assertEqual((book.entry_count, book.members_total), (3, 2))

    def test_read_only_and_secrets(self):
        for obj in (self.member, self.like, self.entry, self.position, self.identity):
            model = type(obj)
            for path in [
                url(model, "add"),
                url(model, "change", obj.pk),
                url(model, "delete", obj.pk),
            ]:
                self.assertEqual(self.client.post(path, {}).status_code, 403, path)
        for obj in (self.user, self.book, self.song):
            self.assertEqual(
                self.client.post(url(type(obj), "delete", obj.pk)).status_code, 403
            )
        self.assertEqual(
            self.client.get(
                url(UserProfile), {"token__startswith": "never"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                url(UserSocialAuth), {"extra_data__token": "never"}
            ).status_code,
            400,
        )
        self.assertContains(self.client.get(url(User, "add")), "password1")
        form = (
            self.client.get(url(User, "change", self.user.pk)).context["adminform"].form
        )
        self.assertNotIn("date_joined", form.fields)
        self.assertNotIn("last_login", form.fields)

    def test_view_only_role(self):
        self.staff("view_song", "view_songbook", "view_songentry")
        self.assertEqual(self.client.get(url(SongMemo)).status_code, 403)
        self.assertEqual(self.client.get(url(UserProfile)).status_code, 403)
        self.assertEqual(
            self.client.post(url(Song, "change", self.song.pk), {}).status_code, 403
        )
        self.assertNotContains(
            self.client.get(url(Song, "change", self.song.pk)), "pending"
        )
        self.assertNotContains(self.client.get(url(SongEntry)), "Number of likes")
        self.assertNotContains(self.client.get(url(Songbook)), "singer")
        self.assertEqual(
            self.client.get(url(Song, "import", self.song.pk)).status_code, 403
        )
        self.assertEqual(self.client.get(url(Songbook, "add")).status_code, 403)

    def test_archives_and_children(self):
        self.book.delete()
        for model in (Songbook, Membership, SongEntry, Like, SongbookUserPosition):
            self.assertFalse(self.rows(model))
        self.assertEqual(self.rows(Songbook, archive="deleted"), [self.book])
        detail = url(Songbook, "change", self.book.pk)
        self.assertContains(self.client.get(detail), "Deleted by cascade")
        self.assertEqual(self.client.post(detail, {}).status_code, 403)
        self.staff("view_songbook")
        self.assertEqual(self.client.get(detail).status_code, 302)

    def book_data(self):
        return {
            "title": "Renamed",
            "action_verb": "DANCE",
            "membership_set-TOTAL_FORMS": "1",
            "membership_set-INITIAL_FORMS": "1",
            "membership_set-0-id": self.member.pk,
            "membership_set-0-user": self.user.pk,
            "membership_set-0-type": "OW",
        }

    def test_owner_guard_and_locked_save(self):
        target = url(Songbook, "change", self.book.pk)
        for changes in (
            {"membership_set-0-type": "PT"},
            {"membership_set-0-DELETE": "on"},
        ):
            response = self.client.post(target, self.book_data() | changes)
            self.assertContains(response, "at least one owner")
        Songbook.objects.filter(pk=self.book.pk).update(
            current_song_position=3, playback_version=9
        )
        with patch("api.admin.broadcast_songbook_update") as broadcast:
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.post(
                    target,
                    self.book_data()
                    | {
                        "current_song_position": "1",
                        "playback_version": "0",
                        "session_key": "FAKE",
                        "is_noodle_mode": "on",
                    },
                )
                self.assertEqual(response.status_code, 302)
                broadcast.assert_not_called()
            broadcast.assert_called_once_with("BAND")
        self.book.refresh_from_db()
        self.assertEqual(
            (
                self.book.current_song_position,
                self.book.playback_version,
                self.book.title,
            ),
            (3, 10, "Renamed"),
        )
        self.assertTrue(self.book.is_noodle_mode)

    def test_owner_required_on_create(self):
        data = {
            "title": "New",
            "action_verb": "DANCE",
            "membership_set-TOTAL_FORMS": "0",
            "membership_set-INITIAL_FORMS": "0",
        }
        self.assertContains(
            self.client.post(url(Songbook, "add"), data), "at least one owner"
        )
        self.assertFalse(Songbook.objects.filter(title="New").exists())

    def test_tab_preview_confirm_validation(self):
        target = url(Song, "import", self.song.pk)
        data = {"tab_html": "invalid"}
        self.assertContains(self.client.post(target, data), "Could not read")
        self.assertContains(
            self.client.post(target, dict(data, tab_url=self.song.url)), "exactly one"
        )
        self.assertContains(
            self.client.post(target, {"tab_url": "https://example.com/tab"}), "trusted"
        )
        replacement = {
            "url": "https://tabs.ultimate-guitar.com/tab/replacement",
            "content": "[Am] example",
        }
        with patch(
            "api.admin_import.TabScraper.load_tab_from_html", return_value=replacement
        ):
            preview = self.client.post(target, data).context["preview"]
            self.song.refresh_from_db()
            self.assertIsNone(self.song.content)
            self.assertContains(
                self.client.post(target, {"preview": preview + "x"}), "Preview expired"
            )
            self.assertEqual(
                self.client.post(target, {"preview": preview}).status_code, 302
            )
            self.song.refresh_from_db()
            self.assertEqual(self.song.content, replacement["content"])
            self.assertNotIn("invalid", LogEntry.objects.latest("pk").change_message)
            self.assertContains(
                self.client.post(target, {"preview": preview}), "Preview expired"
            )
            replacement["url"] = self.entries[1].song.url
            self.assertContains(self.client.post(target, data), "already uses")

    def test_editor_needs_separate_import_permission(self):
        self.staff("view_song", "change_song")
        self.assertEqual(
            self.client.post(url(Song, "import", self.song.pk), {}).status_code, 403
        )

    def test_renumber_only_updates_changed_rows(self):
        old = timezone.now() - timedelta(days=1)
        SongEntry.objects.update(updated_at=old)
        SongEntry.renumber([self.entry, self.entries[2], self.entries[1]])
        self.assertEqual(list(SongEntry.objects.filter(updated_at=old)), [self.entry])

    @patch("api.admin_import.requests.Session")
    def test_import_revalidates_redirects_and_limits_size(self, session):
        stream = session.return_value.__enter__.return_value.stream
        response = stream.return_value.__enter__.return_value
        response.status_code = 302
        response.headers = {"location": "https://example.com/rejected"}
        with self.assertRaisesMessage(ValidationError, "trusted"):
            fetch_source(self.song.url)
        stream.assert_called_once_with(
            "GET", self.song.url, timeout=8, allow_redirects=False
        )
        response.status_code = 200
        response.iter_content.return_value = [b"x" * 1_000_000, b"x" * 1_000_001]
        with self.assertRaisesMessage(ValidationError, "exceeds"):
            fetch_source(self.song.url)

    def test_group_creation_evidence(self):
        Group.objects.create(name="Untracked")
        r = self.client.post(url(Group, "add"), {"name": "Admin created"})
        self.assertEqual(r.status_code, 302)
        first, second = self.rows(Group)
        self.assertEqual(first.name, "Admin created")
        self.assertIsNotNone(first.admin_creation)
        self.assertIsNone(second.admin_creation)
        self.assertContains(self.client.get(url(Group, "change", second.pk)), "Unknown")

    def test_large_lists_and_position_clamping(self):
        users = User.objects.bulk_create(
            [User(username=f"member{i}") for i in range(55)]
        )
        Membership.objects.bulk_create(
            [Membership(songbook=self.book, user=u) for u in users]
        )
        Like.objects.bulk_create([Like(song_entry=self.entry, user=u) for u in users])
        SongMemo.objects.bulk_create(
            [SongMemo(song=self.song, user=u, text="long list") for u in users]
        )
        for obj in (self.entry, self.song):
            change = self.client.get(url(type(obj), "change", obj.pk))
            self.assertEqual(change.context["inline_admin_formsets"], [])
        response = self.client.get(url(Songbook, "change", self.book.pk))
        self.assertEqual(
            response.context["inline_admin_formsets"][0].formset.initial_form_count(), 1
        )
        self.assertEqual(self.rows(Songbook)[0].members_total, 56)
        self.assertEqual(self.rows(SongbookUserPosition)[0].resolved, 1)
        self.book.is_noodle_mode = True
        self.book.save()
        self.assertEqual(
            self.sort(SongbookUserPosition, "effective_position")[0].resolved, 3
        )

    def test_catalog_pagination_and_header_sorts(self):
        Song.objects.bulk_create(
            [
                Song(artist="Z", title=f"Catalog {i:04}", url=f"tab{i}")
                for i in range(1000)
            ]
        )
        self.assertEqual(len(self.rows(Song, p=20)), 50)
        self.assertEqual(self.sort(Song, "entries", True)[0].entry_count, 1)
        self.assertEqual(self.sort(Songbook, "member_count")[0].members_total, 1)
        self.assertEqual(self.sort(SongEntry, "requester")[0].requested_by, self.user)
        self.assertEqual(
            self.sort(Like, "liked_book")[0].song_entry.songbook, self.book
        )
        self.assertEqual(self.sort(SongMemo, "status")[0], self.memo)
        self.assertEqual(self.sort(Song, "created_utc")[0], self.song)

    def test_profile_archive_and_token_preservation(self):
        target = url(UserProfile, "change", self.profile.pk)
        r = self.client.post(
            target, {"columns_to_display": 3, "token": "changed", "user": self.root.pk}
        )
        self.assertEqual(r.status_code, 302)
        self.profile.refresh_from_db()
        self.assertEqual(
            (self.profile.user, self.profile.token, self.profile.columns_to_display),
            (self.user, "never-render-this", 3),
        )
        self.profile.delete()
        response = self.client.get(target)
        self.assertNotContains(response, "never-render-this")
        self.assertContains(response, "Deleted by cascade")
        self.assertEqual(self.client.post(target, {}).status_code, 403)

    def test_new_book_with_owner_and_owner_transfer(self):
        data = self.book_data()
        data.pop("membership_set-0-id")
        data["membership_set-INITIAL_FORMS"] = "0"
        self.assertEqual(self.client.post(url(Songbook, "add"), data).status_code, 302)
        self.assertTrue(
            Membership.objects.filter(
                songbook__title="Renamed", type="OW", user=self.user
            ).exists()
        )
        data = self.book_data() | {
            "membership_set-TOTAL_FORMS": "2",
            "membership_set-0-DELETE": "on",
            "membership_set-1-user": self.root.pk,
            "membership_set-1-type": "OW",
        }
        self.assertEqual(
            self.client.post(url(Songbook, "change", self.book.pk), data).status_code,
            302,
        )
        self.assertEqual(self.book.membership_set.get().user, self.root)

    def test_deleted_song_removed_from_active_lists(self):
        self.song.delete()
        self.assertEqual(self.rows(SongEntry), self.entries[1:])
        self.assertEqual(len(self.rows(Like)), 1)
        self.assertFalse(self.rows(SongMemo))
        self.assertEqual(self.rows(Songbook)[0].entry_count, 2)
        self.assertEqual(self.rows(Song, archive="deleted"), [self.song])

    def test_inline_and_autocomplete_permissions(self):
        self.staff("view_song", "view_songbook", "view_songentry", "view_songmemo")
        self.assertContains(
            self.client.get(url(Song, "change", self.song.pk)), "pending"
        )
        endpoint = reverse("admin:autocomplete")
        params = {
            "app_label": "api",
            "model_name": "songmemo",
            "field_name": "user",
            "term": "sing",
        }
        self.assertEqual(self.client.get(endpoint, params).status_code, 403)
        params.update(field_name="song", term="Artist")
        self.assertEqual(len(self.client.get(endpoint, params).json()["results"]), 3)

    def test_drilldown_filters_keep_search_and_reject_invalid_ids(self):
        response = self.client.get(
            url(SongEntry), {"q": "Artist", "songbook__id__exact": self.book.pk}
        )
        self.assertContains(response, 'name="q" value="Artist"')
        self.assertContains(response, 'aria-label="Songbook ID"')
        self.assertFalse(self.rows(SongEntry, songbook__id__exact="invalid"))
        self.assertFalse(self.rows(Like, song_entry__song__id__exact="1" * 50))
        self.assertEqual(
            self.rows(
                Like,
                song_entry__song__id__exact=self.song.pk,
                user__id__exact=self.user.pk,
            ),
            [self.like],
        )

    def test_admin_headers_and_filter_counts(self):
        for model in (
            Song,
            Songbook,
            SongEntry,
            Membership,
            Like,
            SongbookUserPosition,
            UserProfile,
            WishlistSong,
            SongMemo,
            User,
            Group,
            UserSocialAuth,
        ):
            response = self.client.get(url(model), {"_facets": "1"})
            self.assertEqual(response.status_code, 200)
            cl = response.context["cl"]
            for i, name in enumerate(cl.list_display):
                if name != "action_checkbox" and cl.get_ordering_field(name):
                    with self.subTest(model=model, column=name):
                        self.assertEqual(
                            len(self.rows(model, o=f"-{i}")), cl.result_count
                        )

    def test_imported_creation_time(self):
        import json
        from unittest.mock import mock_open
        from api.db_util import load_songbooks_and_entries

        row = {
            "session_key": "OLDX",
            "songbook_title": "Sample",
            "max_active_songs": None,
            "last_nav_action_taken_at": None,
            "is_noodle_mode": False,
            "url": self.song.url,
            "play_time": None,
            "songbook_created_at": "2020-03-15T02:00:00Z",
            "song_entry_created_at": "2020-03-16T14:05:03Z",
        }
        with patch("api.db_util.open", mock_open(read_data=json.dumps([row]))):
            load_songbooks_and_entries("fixture.json")
        self.assertEqual(
            self.rows(SongEntry, created_at__year=2020)[0].created_at.isoformat(),
            "2020-03-16T14:05:03+00:00",
        )
