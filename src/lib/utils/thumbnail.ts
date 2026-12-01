/** First character of the name, or `?` for an empty one. */
export const thumbnailInitial = (name: string): string => [...name.trim()][0]?.toUpperCase() ?? '?';
