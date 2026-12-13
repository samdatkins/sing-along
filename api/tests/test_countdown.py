from unittest.mock import AsyncMock

from asgiref.sync import async_to_sync
from django.test import TransactionTestCase

from api.consumers import SongbookConsumer
from api.models import Membership, Songbook
from api.tests.factories.song_entry import SongEntryFactory
from api.tests.factories.user import UserFactory


class CountdownTests(TransactionTestCase):
    def setUp(self):
        self.book = Songbook.objects.create(title="Friday")
        self.host = UserFactory()
        self.guest = UserFactory()
        Membership.objects.create(
            user=self.host, songbook=self.book, type=Membership.MemberType.OWNER
        )
        Membership.objects.create(user=self.guest, songbook=self.book)
        current = SongEntryFactory(songbook=self.book, position=1, requested_by=self.host)
        self.upcoming = SongEntryFactory(songbook=self.book, position=3, requested_by=self.guest)
        self.socket = SongbookConsumer()
        self.socket.session_key = self.book.session_key
        self.socket.scope = {"user": self.host}
        self.socket.channel_layer = AsyncMock()
        self.socket.group_name = "songbook_test"
        self.broadcast = self.socket.channel_layer.group_send
        self.message = dict(
            type="requester_countdown", seconds=5, playback_version=0, current_id=current.pk
        )

    def send(self, **changes):
        async_to_sync(self.socket.receive_json)({**self.message, **changes})

    def test_only_next_public_requester_is_broadcast(self):
        self.send(requester={"id": self.host.pk})
        self.broadcast.assert_awaited_once()
        group, cue = self.broadcast.await_args.args
        self.assertEqual(group, self.socket.group_name)
        self.assertEqual(cue["next_id"], self.upcoming.pk)
        self.assertEqual(cue["requester"]["id"], self.guest.pk)
        self.assertNotIn("email", cue["requester"])
        self.assertNotIn("title", cue)

    def test_ignore_stale_invalid_and_guest_cues(self):
        self.send(playback_version=1)
        self.send(current_id=self.upcoming.pk)
        self.send(seconds=6)
        self.send(seconds=0)
        self.socket.scope["user"] = self.guest
        self.send()
        self.broadcast.assert_not_awaited()

    def test_skip_missing_requester_end_and_noodle_mode(self):
        self.send(current_id=self.upcoming.pk)
        self.book.is_noodle_mode = True
        self.book.save()
        self.send()
        self.book.is_noodle_mode = False
        self.book.save()
        self.upcoming.requested_by = None
        self.upcoming.save()
        self.send()
        self.upcoming.delete()
        self.send()
        self.broadcast.assert_not_awaited()
