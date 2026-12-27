//go:build linux

// The operations of sharp 0.35's pipeline (src/pipeline.cc, src/common.cc) that
// resize() and webp() lead to, in its order and with its options.
#include <dlfcn.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "render.h"

typedef struct _VipsImage VipsImage;
typedef size_t GType;

#define SYMBOLS(X)                                                                        \
	X(int, vips_init, (const char *))                                                 \
	X(void, vips_concurrency_set, (int))                                              \
	X(void, vips_cache_set_max, (int))                                                \
	X(const char *, vips_error_buffer, (void))                                        \
	X(void, vips_error_clear, (void))                                                 \
	X(void, vips_thread_shutdown, (void))                                             \
	X(unsigned int, g_log_set_handler, (const char *, int, void *, void *))           \
	X(void, g_object_unref, (void *))                                                 \
	X(void, g_free, (void *))                                                         \
	X(int, vips_enum_from_nick, (const char *, GType, const char *))                  \
	X(GType, vips_interpretation_get_type, (void))                                    \
	X(GType, vips_band_format_get_type, (void))                                       \
	X(GType, vips_access_get_type, (void))                                            \
	X(GType, vips_fail_on_get_type, (void))                                           \
	X(GType, vips_kernel_get_type, (void))                                            \
	X(GType, vips_intent_get_type, (void))                                            \
	X(GType, vips_blob_get_type, (void))                                              \
	X(const char *, vips_foreign_find_load_buffer, (const void *, size_t))            \
	X(VipsImage *, vips_image_new_from_buffer, (const void *, size_t, const char *, ...)) \
	X(int, vips_jpegload_buffer, (void *, size_t, VipsImage **, ...))                 \
	X(int, vips_webpload_buffer, (void *, size_t, VipsImage **, ...))                 \
	X(int, vips_svgload_buffer, (void *, size_t, VipsImage **, ...))                  \
	X(int, vips_image_get_width, (const VipsImage *))                                 \
	X(int, vips_image_get_height, (const VipsImage *))                                \
	X(int, vips_image_get_bands, (const VipsImage *))                                 \
	X(int, vips_image_get_format, (const VipsImage *))                                \
	X(int, vips_image_get_interpretation, (const VipsImage *))                        \
	X(int, vips_image_get_page_height, (VipsImage *))                                 \
	X(GType, vips_image_get_typeof, (const VipsImage *, const char *))                \
	X(int, vips_image_get_int, (const VipsImage *, const char *, int *))              \
	X(void, vips_image_set_int, (VipsImage *, const char *, int))                     \
	X(int, vips_image_remove, (VipsImage *, const char *))                            \
	X(int, vips_image_hasalpha, (VipsImage *))                                        \
	X(int, vips_copy, (VipsImage *, VipsImage **, ...))                               \
	X(int, vips_cast, (VipsImage *, VipsImage **, int, ...))                          \
	X(int, vips_premultiply, (VipsImage *, VipsImage **, ...))                        \
	X(int, vips_unpremultiply, (VipsImage *, VipsImage **, ...))                      \
	X(int, vips_icc_transform, (VipsImage *, VipsImage **, const char *, ...))        \
	X(int, vips_resize, (VipsImage *, VipsImage **, double, ...))                     \
	X(int, vips_extract_area, (VipsImage *, VipsImage **, int, int, int, int, ...))   \
	X(int, vips_colourspace, (VipsImage *, VipsImage **, int, ...))                   \
	X(int, vips_webpsave_buffer, (VipsImage *, void **, size_t *, ...))

#define DECLARE(result, name, arguments) static result(*p_##name) arguments;
SYMBOLS(DECLARE)

static struct {
	int sequential, warning, lanczos3, perceptual;
	int srgb, rgb16, grey16, labs, cmyk;
	int ushort_format;
} nick;

static void ignore_warning(const char *domain, int level, const char *message, void *data) {}

const char *vips_open(const char *path) {
	void *library = dlopen(path, RTLD_NOW | RTLD_LOCAL);
	if (library == NULL) return dlerror();
#define RESOLVE(result, name, arguments)                       \
	*(void **)(&p_##name) = dlsym(library, #name);         \
	if (p_##name == NULL) return "missing symbol " #name;
	SYMBOLS(RESOLVE)
	if (p_vips_init("bissbilanz") != 0) return "vips_init failed";
	// sharp limits libvips to one thread on glibc only; on musl, as in the
	// production image, libvips decides. sharp's operation cache is left out,
	// which would remember loaders by the address of buffers that are long freed.
#ifdef __GLIBC__
	p_vips_concurrency_set(1);
#endif
	p_vips_cache_set_max(0);
	p_g_log_set_handler("VIPS", 1 << 4, (void *)ignore_warning, NULL);

#define NICK(field, type, name) nick.field = p_vips_enum_from_nick("bissbilanz", p_##type##_get_type(), name);
	NICK(sequential, vips_access, "sequential")
	NICK(warning, vips_fail_on, "warning")
	NICK(lanczos3, vips_kernel, "lanczos3")
	NICK(perceptual, vips_intent, "perceptual")
	NICK(srgb, vips_interpretation, "srgb")
	NICK(rgb16, vips_interpretation, "rgb16")
	NICK(grey16, vips_interpretation, "grey16")
	NICK(labs, vips_interpretation, "labs")
	NICK(cmyk, vips_interpretation, "cmyk")
	NICK(ushort_format, vips_band_format, "ushort")
	return NULL;
}

enum kind { JPEG, WEBP, SVG, GIF, HEIF, PAGED, PLAIN };

// What loaderToType knows, by the class names vips_foreign_find_load_buffer gives.
static int image_type(const char *loader, enum kind *kind) {
	static const struct {
		const char *name;
		enum kind kind;
	} types[] = {
		{"Jpeg", JPEG},    {"Uhdr", JPEG},   {"Png", PLAIN},   {"Webp", WEBP},  {"Tiff", PAGED},
		{"Gif", GIF},      {"Nsgif", GIF},   {"Jp2k", PAGED},  {"Svg", SVG},    {"Heif", HEIF},
		{"Pdf", PAGED},    {"Magick", PAGED}, {"Magick7", PAGED}, {"Ppm", PLAIN}, {"Jxl", PAGED},
		{"Rad", PLAIN},    {"DcRaw", PLAIN},
	};
	static const char prefix[] = "VipsForeignLoad";
	if (loader == NULL || strncmp(loader, prefix, strlen(prefix)) != 0) return 0;
	loader += strlen(prefix);
	for (size_t i = 0; i < sizeof(types) / sizeof(types[0]); i++) {
		size_t length = strlen(types[i].name);
		if (strncmp(loader, types[i].name, length) == 0 &&
		    (strcmp(loader + length, "Buffer") == 0 || loader[length] == '\0')) {
			*kind = types[i].kind;
			return 1;
		}
	}
	return 0;
}

// Every image made on the way; they are released together at the end.
struct images {
	VipsImage *list[24];
	int count;
};

static VipsImage *keep(struct images *images, VipsImage *image) {
	images->list[images->count++] = image;
	return image;
}

static VipsImage *open_buffer(const void *data, size_t length, enum kind kind, int page) {
	const char *access = "access", *fail = "fail_on";
	switch (kind) {
	case SVG:
		return p_vips_image_new_from_buffer(data, length, "", access, nick.sequential, fail, nick.warning,
						    "dpi", 72.0, "stylesheet", "", "high_bitdepth", 0, NULL);
	case WEBP:
	case GIF:
	case HEIF:
	case PAGED:
		return p_vips_image_new_from_buffer(data, length, "", access, nick.sequential, fail, nick.warning,
						    "n", 1, "page", page, NULL);
	default:
		return p_vips_image_new_from_buffer(data, length, "", access, nick.sequential, fail, nick.warning,
						    NULL);
	}
}

// ResolveShrink for a width and a height, never enlarging. cover is Canvas::CROP,
// otherwise Canvas::MAX.
static void resolve_shrink(int width, int height, int target, int cover, double *hshrink, double *vshrink) {
	double h = (double)width / target, v = (double)height / target;
	if (cover ? h < v : h > v)
		v = h;
	else
		h = v;
	h = h > 1.0 ? h : 1.0;
	v = v > 1.0 ? v : 1.0;
	*hshrink = h < width ? h : width;
	*vshrink = v < height ? v : height;
}

static int is16bit(int interpretation) {
	return interpretation == nick.rgb16 || interpretation == nick.grey16;
}

#define NEXT(call)                    \
	do {                          \
		if (call) return -1;  \
		image = keep(images, out); \
	} while (0)

static int render(struct images *images, const void *data, size_t length, double limit_pixels, int max,
		  int inside, int quality, void **buffer, size_t *buffer_length, const char **failure) {
	VipsImage *image, *out;
	enum kind kind;
	if (!image_type(p_vips_foreign_find_load_buffer(data, length), &kind)) {
		*failure = "Input buffer contains unsupported image format";
		return -1;
	}
	if ((image = open_buffer(data, length, kind, 0)) == NULL) return -1;
	keep(images, image);
	if (kind == HEIF && p_vips_image_get_typeof(image, "n-pages") &&
	    p_vips_image_get_typeof(image, "heif-primary")) {
		int pages = 0, primary = 0;
		p_vips_image_get_int(image, "n-pages", &pages);
		p_vips_image_get_int(image, "heif-primary", &primary);
		if (pages > 1 && primary != 0) {
			if ((image = open_buffer(data, length, kind, primary)) == NULL) return -1;
			keep(images, image);
		}
	}
	if (kind == SVG) NEXT(p_vips_copy(image, &out, "xres", 72.0 / 25.4, "yres", 72.0 / 25.4, NULL));
	if ((double)p_vips_image_get_width(image) * p_vips_image_get_height(image) > limit_pixels) {
		*failure = "Input image exceeds pixel limit";
		return -1;
	}
	if (p_vips_image_get_bands(image) > 5) {
		*failure = "Input image exceeds channel limit";
		return -1;
	}

	int cover = !inside;
	double hshrink, vshrink;
	resolve_shrink(p_vips_image_get_width(image), p_vips_image_get_height(image), max, cover, &hshrink, &vshrink);

	// Shrink on load.
	double shrink = hshrink < vshrink ? hshrink : vshrink;
	int jpeg_shrink = 1;
	double scale = 1.0;
	if (kind == JPEG) {
		if (shrink >= 8)
			jpeg_shrink = 8;
		else if (shrink >= 4)
			jpeg_shrink = 4;
		else if (shrink >= 2)
			jpeg_shrink = 2;
		if (jpeg_shrink > 1 && (int)shrink == jpeg_shrink) jpeg_shrink /= 2;
	} else if (kind == WEBP && shrink > 1.0) {
		scale = 1.0 / shrink;
	} else if (kind == SVG) {
		scale = 1.0 / shrink;
	}
	if (jpeg_shrink > 1) {
		if (p_vips_jpegload_buffer((void *)data, length, &out, "access", nick.sequential, "fail_on",
					   nick.warning, "shrink", jpeg_shrink, NULL))
			return -1;
		image = keep(images, out);
	} else if (scale != 1.0 && kind == WEBP) {
		if (p_vips_webpload_buffer((void *)data, length, &out, "access", nick.sequential, "fail_on",
					   nick.warning, "n", 1, "page", 0, "scale", scale, NULL))
			return -1;
		image = keep(images, out);
	} else if (scale != 1.0) {
		if (p_vips_svgload_buffer((void *)data, length, &out, "access", nick.sequential, "fail_on",
					  nick.warning, "dpi", 72.0, "stylesheet", "", "high_bitdepth", 0, "scale",
					  scale, NULL))
			return -1;
		image = keep(images, out);
		if (p_vips_image_get_width(image) > 32767 || p_vips_image_get_height(image) > 32767) {
			*failure = "Input SVG image will exceed 32767x32767 pixel limit when scaled";
			return -1;
		}
	} else if (kind == SVG &&
		   (p_vips_image_get_width(image) > 32767 || p_vips_image_get_height(image) > 32767)) {
		*failure = "Input SVG image exceeds 32767x32767 pixel limit";
		return -1;
	}

	if (p_vips_image_get_typeof(image, "gainmap") || p_vips_image_get_typeof(image, "gainmap-data")) {
		NEXT(p_vips_copy(image, &out, NULL));
		p_vips_image_remove(image, "gainmap");
		p_vips_image_remove(image, "gainmap-data");
	}

	int height = p_vips_image_get_height(image);
	int page_height = p_vips_image_get_page_height(image);
	resolve_shrink(p_vips_image_get_width(image), page_height, max, cover, &hshrink, &vshrink);
	int target_height = (int)rint(page_height / vshrink);
	if (height > page_height) vshrink = (double)height / target_height;

	// Colour management.
	int interpretation = p_vips_image_get_interpretation(image);
	const char *processing = interpretation == nick.rgb16 ? "p3" : "srgb";
	int imported_to_p3 = 0;
	if (p_vips_image_get_typeof(image, "icc-profile-data") == p_vips_blob_get_type() &&
	    interpretation != nick.labs && interpretation != nick.grey16) {
		if (p_vips_icc_transform(image, &out, processing, "embedded", 1, "depth",
					 is16bit(interpretation) ? 16 : 8, "intent", nick.perceptual, NULL)) {
			p_vips_error_clear();
		} else {
			image = keep(images, out);
			imported_to_p3 = p_vips_image_get_interpretation(image) == nick.rgb16;
		}
	} else if (interpretation == nick.cmyk) {
		NEXT(p_vips_icc_transform(image, &out, processing, "input_profile", "cmyk", "intent",
					  nick.perceptual, NULL));
	}

	int resize = hshrink != 1.0 || vshrink != 1.0;
	int format = p_vips_image_get_format(image);
	int premultiply = p_vips_image_hasalpha(image) && resize;
	if (premultiply) {
		NEXT(p_vips_premultiply(image, &out, NULL));
		NEXT(p_vips_cast(image, &out, format, NULL));
	}
	if (resize)
		NEXT(p_vips_resize(image, &out, 1.0 / hshrink, "vscale", 1.0 / vshrink, "kernel", nick.lanczos3,
				   NULL));

	int width = p_vips_image_get_width(image);
	height = p_vips_image_get_height(image);
	if (cover && (width != max || height != max)) {
		int w = max < width ? max : width, h = max < height ? max : height;
		NEXT(p_vips_extract_area(image, &out, (width - w + 1) / 2, (height - h + 1) / 2, w, h, NULL));
	}

	if (premultiply) {
		NEXT(p_vips_unpremultiply(image, &out, NULL));
		NEXT(p_vips_cast(image, &out, format, NULL));
	}
	if (is16bit(p_vips_image_get_interpretation(image)))
		NEXT(p_vips_cast(image, &out, nick.ushort_format, NULL));
	if (imported_to_p3)
		NEXT(p_vips_icc_transform(image, &out, "srgb", "input_profile", "p3", "intent", nick.perceptual,
					  NULL));
	interpretation = p_vips_image_get_interpretation(image);
	if (interpretation != nick.srgb)
		NEXT(p_vips_colourspace(image, &out, nick.srgb, "source_space", interpretation, NULL));

	NEXT(p_vips_copy(image, &out, NULL));
	p_vips_image_set_int(image, "loop", 1);

	int final_height = p_vips_image_get_typeof(image, "page-height") ? p_vips_image_get_page_height(image)
									 : p_vips_image_get_height(image);
	if (p_vips_image_get_width(image) > 16383 || final_height > 16383) {
		*failure = "Processed image is too large for the WebP format";
		return -1;
	}
	return p_vips_webpsave_buffer(image, buffer, buffer_length, "keep", 0, "Q", quality, "lossless", 0,
				      "near_lossless", 0, "smart_subsample", 0, "smart_deblock", 0, "preset", 0,
				      "effort", 4, "min_size", 0, "mixed", 0, "exact", 0, "alpha_q", 100, NULL);
}

int vips_render(const void *data, size_t length, double limit_pixels, int max, int inside, int quality,
		void **out, size_t *out_length, char **message) {
	struct images images = {{0}, 0};
	const char *failure = NULL;
	int result = render(&images, data, length, limit_pixels, max, inside, quality, out, out_length, &failure);
	if (result != 0) *message = strdup(failure != NULL ? failure : p_vips_error_buffer());
	while (images.count > 0) p_g_object_unref(images.list[--images.count]);
	p_vips_error_clear();
	p_vips_thread_shutdown();
	return result;
}

void vips_free(void *out) { p_g_free(out); }
