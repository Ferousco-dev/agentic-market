import sqlite3
import tempfile
import unittest
from pathlib import Path

from village import db, eventlog


class EventLogTests(unittest.TestCase):
    def setUp(self):
        self.conn = db.connect(":memory:")
        self.addCleanup(self.conn.close)
        db.migrate(self.conn)

    def test_append_then_read_in_order(self):
        first = eventlog.append(
            self.conn, day=1, actor="ade", kind="message", body={"to": "bisi", "text": "E kaaro"}
        )
        second = eventlog.append(
            self.conn, day=1, actor="bisi", kind="offer", body={"good": "yam"}, accepted=False
        )
        events = eventlog.read(self.conn)
        self.assertEqual([e.id for e in events], [first, second])
        self.assertEqual(events[0].body["text"], "E kaaro")
        self.assertTrue(events[0].accepted)
        self.assertFalse(events[1].accepted)
        self.assertEqual([e.id for e in eventlog.read(self.conn, after_id=first)], [second])

    def test_log_rows_cannot_be_edited(self):
        eventlog.append(self.conn, day=1, actor="ade", kind="message", body={})
        with self.assertRaises(sqlite3.DatabaseError):
            self.conn.execute("UPDATE events SET actor = 'someone else'")
        self.assertEqual(eventlog.read(self.conn)[0].actor, "ade")

    def test_log_rows_cannot_be_deleted(self):
        eventlog.append(self.conn, day=1, actor="ade", kind="message", body={})
        with self.assertRaises(sqlite3.DatabaseError):
            self.conn.execute("DELETE FROM events")
        self.assertEqual(len(eventlog.read(self.conn)), 1)

    def test_migrate_twice_applies_once(self):
        self.assertEqual(db.migrate(self.conn), [])

    def test_database_file_is_created_with_its_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "nested" / "village.db"
            conn = db.connect(path)
            self.assertEqual(db.migrate(conn), ["0001_events.sql"])
            conn.close()
            self.assertTrue(path.exists())


if __name__ == "__main__":
    unittest.main()
