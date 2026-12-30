"""Run from the repository root with python -m unittest discover -s tests."""
import unittest

import rooms


class RoomTest(unittest.TestCase):
    def setUp(self):
        rooms.ROOMS.clear()
        self.addCleanup(rooms.ROOMS.clear)
        self.code = None
        self.host = self.join(0)

    def join(self, now):
        status, data = rooms.update(dict(op="join" if self.code else "create",
                                        room=self.code or "", duration=7200, pos=90), now)
        self.assertEqual(status, 200)
        self.code = data["room"]
        return data["peer"]

    def poll(self, key, now):
        return rooms.update(dict(op="poll", room=self.code, peer=key), now)

    def test_capacity_and_shared_controls(self):
        viewers = [self.host] + [self.join(0) for _ in range(7)]
        self.assertEqual(rooms.update(dict(op="join", room=self.code, duration=7200), 1)[0], 409)
        rooms.update(dict(op="set", room=self.code, peer=viewers[-1], pos=100, playing=True), 2)
        for key in viewers:
            status, data = self.poll(key, 6)
            self.assertEqual((status, data["count"], data["capacity"], data["pos"]), (200, 8, 8, 104))
        rooms.update(dict(op="leave", room=self.code, peer=viewers.pop()), 7)
        self.join(8)

    def test_short_sleep_and_one_hour_timeout(self):
        guest = self.join(0)
        self.assertEqual(self.poll(guest, 59)[1]["pos"], 90)
        self.assertEqual(self.poll(self.host, 3599)[1]["count"], 2)
        self.assertEqual(self.poll(guest, 3659)[0], 410)
        self.assertEqual(self.poll(self.host, 3660)[1]["count"], 1)
        self.assertEqual(self.poll(self.host, 7260)[0], 404)

    def test_active_room_still_expires_after_one_day(self):
        for now in range(1800, 86400, 1800):
            self.assertEqual(self.poll(self.host, now)[0], 200)
        self.assertEqual(self.poll(self.host, 86399)[0], 200)
        self.assertEqual(self.poll(self.host, 86400)[0], 404)
