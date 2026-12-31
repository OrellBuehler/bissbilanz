// Preloaded by bun.sh: sharp asks this which library to load, and it looks at the machine.
import libc from 'detect-libc';

Object.assign(libc, { isNonGlibcLinuxSync: () => true, familySync: () => 'musl' });
