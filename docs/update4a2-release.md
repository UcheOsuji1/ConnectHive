# Update 4A.2 release note

Hive Chat uses persistent per-room read boundaries. Hive Home still displays the older Hive-wide count returned by its home endpoint. That endpoint measures messages against hive_last_seen, so its count can differ from room badges after a read or Mark Unread. A follow-up can reconcile the Hive Home count with the room read model while keeping its existing access rules.

Release source is 5dc212adcc62afc18ae5c7df0b25191a69237e3f. Its approved browser and isolated backend evidence remains in the original acceptance record. The production branch carries implementation changes and migration 018 without the fixture scripts or screenshot artifacts.
