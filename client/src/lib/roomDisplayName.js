export function roomDisplayName(room) {
  return room?.is_default && room.name?.toLowerCase() === 'general' ? 'General' : room?.name;
}
