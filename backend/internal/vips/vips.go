//go:build linux

// Package vips renders images with libvips the way sharp does, so that the
// stored bytes are the same. The library is opened when it is first needed: the
// program builds without its headers and starts without it.
package vips

/*
#cgo LDFLAGS: -ldl
#include <stdlib.h>
#include "render.h"
*/
import "C"

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"unsafe"
)

// ErrUnavailable is a server without libvips.
var ErrUnavailable = errors.New("vips: libvips could not be loaded")

// Options are what sharp's resize() and webp() are given.
type Options struct {
	// Max is the width and height to resize to, without enlargement.
	Max int
	// Inside keeps the whole image within Max; otherwise it is cropped to cover it.
	Inside  bool
	Quality int
}

var (
	load    sync.Once
	loadErr error
	// sharp runs on libuv's pool of four threads.
	running = make(chan struct{}, 4)
)

// libraries lists where the library of the sharp package may be.
func libraries() []string {
	if path := os.Getenv("VIPS_LIBRARY"); path != "" {
		return []string{path}
	}
	dir, err := os.Getwd()
	if err != nil {
		return nil
	}
	for {
		found, _ := filepath.Glob(filepath.Join(dir, "node_modules/@img/*/lib/libvips-cpp.so.*"))
		if len(found) > 0 {
			return found
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return nil
		}
		dir = parent
	}
}

func open() error {
	load.Do(func() {
		failures := []error{ErrUnavailable}
		for _, path := range libraries() {
			name := C.CString(path)
			message := C.vips_open(name)
			C.free(unsafe.Pointer(name))
			if message == nil {
				return
			}
			failures = append(failures, fmt.Errorf("%s: %s", path, C.GoString(message)))
		}
		loadErr = errors.Join(failures...)
	})
	return loadErr
}

// WebP is sharp(input, { limitInputPixels }).resize(…).webp({ quality }).toBuffer().
func WebP(input []byte, limitInputPixels int, o Options) ([]byte, error) {
	if err := open(); err != nil {
		return nil, err
	}
	if len(input) == 0 {
		return nil, errors.New("Input Buffer is empty")
	}
	running <- struct{}{}
	defer func() { <-running }()
	// libvips keeps buffers per thread.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	data := C.CBytes(input)
	defer C.free(data)
	var out unsafe.Pointer
	var length C.size_t
	var message *C.char
	inside := C.int(0)
	if o.Inside {
		inside = 1
	}
	if C.vips_render(data, C.size_t(len(input)), C.double(limitInputPixels), C.int(o.Max), inside, C.int(o.Quality), &out, &length, &message) != 0 {
		defer C.free(unsafe.Pointer(message))
		return nil, errors.New(C.GoString(message))
	}
	defer C.vips_free(out)
	return C.GoBytes(out, C.int(length)), nil
}
