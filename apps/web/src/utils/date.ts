import { format, isToday, isYesterday, parseISO } from 'date-fns';

export function getLocalDateKey(isoString: string): string {
  const date = parseISO(isoString);
  return format(date, 'yyyy-MM-dd');
}

export function formatDateDividerLabel(isoString: string): string {
  const date = parseISO(isoString);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'MMMM d, yyyy');
}

export function formatMessageTime(isoString: string): string {
  return format(parseISO(isoString), 'h:mm a');
}

export function formatSidebarTime(isoString: string): string {
  const date = parseISO(isoString);
  if (isToday(date)) return format(date, 'h:mm a');
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'MMM d');
}

export function formatLastSeen(isoString: string | null): string {
  if (!isoString) return 'Last seen recently';
  const date = parseISO(isoString);
  if (isToday(date)) return `last seen today at ${format(date, 'h:mm a')}`;
  if (isYesterday(date)) return `last seen yesterday at ${format(date, 'h:mm a')}`;
  return `last seen ${format(date, 'MMM d')} at ${format(date, 'h:mm a')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
