#include <stddef.h>

// Loads libvips; NULL, or why it could not.
const char *vips_open(const char *path);

// Renders data as WebP into *out, which vips_free releases. Returns non-zero and
// a message to free() when the image cannot be read.
int vips_render(const void *data, size_t length, double limit_pixels, int max, int inside, int quality,
		void **out, size_t *out_length, char **message);

void vips_free(void *out);
