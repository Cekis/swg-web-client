#define SWG_CRT_C99_SNPRINTF 1  // platform emulation written for C99 snprintf results (win32api/WasmCrtSnprintf.h)
// ======================================================================
// WasmCrt.cpp - MSVC CRT functions with MSVC x64 semantics (win32 worker).
// ======================================================================

#include "sharedFoundation/FirstSharedFoundation.h"
#include "../../../../../../wasm/win32/include/win32api/WasmCrt.h"
#include "../../../../../../wasm/win32/include/win32api/WasmWin32Api.h"   // TIME_ZONE_INFORMATION (GetTimeZoneInformation)
#include "../../../../../../wasm/win32/include/sys/timeb.h"
#include <time.h>
#include <stdio.h>
#include <stdlib.h>

#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <math.h>
#include <stdarg.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <unistd.h>

extern "C" int swg_win32_path_to_unix(const char *win32Path, char *unixPath, int unixPathSize);

// The MSVC long is 32-bit on Win32 and x64 (LLP64); on wasm64 (LP64) LONG_MAX is 2^63-1, so the MSVC 2 GB
// limits below use this native value on both wasm32 (where it equals LONG_MAX) and wasm64.
#define SWG_CRT_LONG_MAX 2147483647L

namespace
{
	bool mapPath(const char *path, char *out, size_t size)
	{
		if (!path) { errno = EINVAL; return false; }
		if (!*path) { errno = ENOENT; return false; }
		if (!swg_win32_path_to_unix(path, out, static_cast<int>(size))) { errno = ENOENT; return false; }
		return true;
	}

	bool hasExecExtension(const char *path)
	{
		const char *dot = strrchr(path, '.');
		const char *sep = strpbrk(path, "\\/") ? strrchr(path, '/') : 0;
		const char *bs = strrchr(path, '\\');
		if (bs > sep) sep = bs;
		if (!dot || (sep && dot < sep)) return false;
		return !strcasecmp(dot, ".exe") || !strcasecmp(dot, ".com") || !strcasecmp(dot, ".bat") || !strcasecmp(dot, ".cmd");
	}

	// Fill an MSVC _stat from POSIX stat (MSVC: drive number in st_dev/st_rdev,
	// st_ino/uid/gid 0, read bit always, write bit unless read-only, exec bit
	// for directories and .exe/.com/.bat/.cmd; files over 2 GB -> EOVERFLOW).
	int fill(struct stat const &st, const char *nameForExec, unsigned int drive, struct _stat *b)
	{
		if (S_ISREG(st.st_mode) && st.st_size > SWG_CRT_LONG_MAX) { errno = EOVERFLOW; return -1; }
		memset(b, 0, sizeof(*b));
		unsigned short mode = 0;
		if (S_ISDIR(st.st_mode)) mode = _S_IFDIR | _S_IEXEC;
		else if (S_ISREG(st.st_mode)) mode = _S_IFREG;
		else if (S_ISFIFO(st.st_mode)) mode = _S_IFIFO;
		else mode = _S_IFCHR;
		mode |= _S_IREAD;
		if (st.st_mode & 0200) mode |= _S_IWRITE;
		if (nameForExec && S_ISREG(st.st_mode) && hasExecExtension(nameForExec)) mode |= _S_IEXEC;
		mode |= static_cast<unsigned short>((mode & 0700) >> 3);
		mode |= static_cast<unsigned short>((mode & 0700) >> 6);
		b->st_mode = mode;
		b->st_dev = b->st_rdev = drive;
		b->st_nlink = 1;
		b->st_size = S_ISREG(st.st_mode) ? static_cast<long>(st.st_size) : 0;
		b->st_atim.tv_sec = st.st_atim.tv_sec;
		b->st_mtim.tv_sec = st.st_mtim.tv_sec;
		b->st_ctim.tv_sec = st.st_ctim.tv_sec;
		return 0;
	}
}

extern "C" int _stat(const char *path, struct _stat *buffer)
{
	if (!buffer) { errno = EINVAL; return -1; }
	char p[PATH_MAX];
	if (!mapPath(path, p, sizeof(p))) return -1;
	// MSVC: a trailing separator is accepted only for a directory root ("Z:\")
	size_t const n = strlen(path);
	if (n > 1 && (path[n - 1] == '\\' || path[n - 1] == '/') && !(n == 3 && path[1] == ':')) { errno = ENOENT; return -1; }
	struct stat st;
	if (stat(p, &st) != 0) { errno = ENOENT; return -1; }
	return fill(st, path, 25 /* Z: */, buffer);
}

extern "C" int _fstat(int fd, struct _stat *buffer)
{
	if (!buffer) { errno = EINVAL; return -1; }
	struct stat st;
	if (fstat(fd, &st) != 0) { errno = EBADF; return -1; }
	// MSVC _fstat: st_dev/st_rdev hold the descriptor, no exec bit from a name
	return fill(st, 0, static_cast<unsigned int>(fd), buffer);
}

extern "C" int _access(const char *path, int mode)
{
	if (mode & ~6) { errno = EINVAL; return -1; }   // MSVC: 0, 2, 4, 6 only
	char p[PATH_MAX];
	if (!mapPath(path, p, sizeof(p))) return -1;
	struct stat st;
	if (stat(p, &st) != 0) { errno = ENOENT; return -1; }
	// Windows: everything is readable; write only if not read-only (directories always pass)
	if ((mode & 2) && !S_ISDIR(st.st_mode) && !(st.st_mode & 0200)) { errno = EACCES; return -1; }
	return 0;
}

extern "C" int _chmod(const char *path, int pmode)
{
	char p[PATH_MAX];
	if (!mapPath(path, p, sizeof(p))) return -1;
	struct stat st;
	if (stat(p, &st) != 0) { errno = ENOENT; return -1; }
	// MSVC: only _S_IWRITE matters (read-only attribute)
	mode_t const m = (pmode & _S_IWRITE) ? (st.st_mode | 0200) : (st.st_mode & ~0222);
	return chmod(p, m & 07777) == 0 ? 0 : (errno = ENOENT, -1);
}

extern "C" int _unlink(const char *path)
{
	char p[PATH_MAX];
	if (!mapPath(path, p, sizeof(p))) return -1;
	struct stat st;
	if (stat(p, &st) != 0) { errno = ENOENT; return -1; }
	if (S_ISDIR(st.st_mode) || !(st.st_mode & 0200)) { errno = EACCES; return -1; }  // directory or read-only
	return unlink(p) == 0 ? 0 : (errno = EACCES, -1);
}

// A text-mode fopen stream (WasmCrtPath.cpp, FILES-20) is a musl cookie stream with no descriptor of its own: answer
// the real stream's. Weak, so a link without WasmCrtPath.cpp keeps plain fileno.
extern "C" int swg_crt_text_fileno(FILE *stream) __attribute__((weak));
extern "C" int _fileno(FILE *stream)
{
	if (!stream) { errno = EINVAL; return -1; }
	int const fd = fileno(stream);
	if (fd < 0 && swg_crt_text_fileno) { int const real = swg_crt_text_fileno(stream); if (real >= 0) return real; }
	return fd;
}

extern "C" long _filelength(int fd)
{
	struct stat st;
	if (fd < 0 || fstat(fd, &st) != 0) { errno = EBADF; return -1L; }
	if (st.st_size > SWG_CRT_LONG_MAX) { errno = EINVAL; return -1L; }   // MSVC: over 2 GB is an error for the long result
	return static_cast<long>(st.st_size);
}

// Low-level I/O. Divergence: _O_TEXT (CRLF/Ctrl-Z translation) is not
// performed; every descriptor behaves as _O_BINARY. The client opens no file
// with _open (it uses fopen/CreateFile), see NOTES-win32.md.
extern "C" int _open(const char *path, int oflag, ...)
{
	int pmode = _S_IREAD | _S_IWRITE;
	if (oflag & _O_CREAT) { va_list a; va_start(a, oflag); pmode = va_arg(a, int); va_end(a); }
	char p[PATH_MAX];
	if (!mapPath(path, p, sizeof(p))) return -1;
	if ((oflag & (_O_TEXT | _O_BINARY)) == (_O_TEXT | _O_BINARY) || (oflag & O_ACCMODE) == O_ACCMODE) { errno = EINVAL; return -1; }
	int const f = (oflag & (O_ACCMODE | O_APPEND | O_CREAT | O_TRUNC | O_EXCL | O_CLOEXEC));
	if (oflag & _O_TEMPORARY) { errno = EINVAL; return -1; }   // delete-on-close: not provided (unused)
	// MSVC: pmode only decides the read-only attribute of a new file
	mode_t const m = (pmode & _S_IWRITE) ? 0666 : 0444;
	return open(p, f, m);
}

extern "C" int _read(int fd, void *buffer, unsigned int count)
{
	if (count > INT_MAX) { errno = EINVAL; return -1; }
	ssize_t const r = read(fd, buffer, count);
	return static_cast<int>(r);
}

extern "C" int _write(int fd, const void *buffer, unsigned int count)
{
	if (count > INT_MAX) { errno = EINVAL; return -1; }
	ssize_t const r = write(fd, buffer, count);
	return static_cast<int>(r);
}

extern "C" int _close(int fd) { return close(fd); }

extern "C" int _creat(const char *path, int pmode) { return _open(path, _O_CREAT | _O_TRUNC | _O_WRONLY, pmode); }

extern "C" long _lseek(int fd, long offset, int origin)
{
	if (origin < 0 || origin > 2) { errno = EINVAL; return -1L; }
#if defined(__wasm64__)
	offset = static_cast<int>(offset);   // the native offset parameter is a 32-bit long
#endif
	off_t const r = lseek(fd, offset, origin);
	if (r < 0) return -1L;
	if (r > SWG_CRT_LONG_MAX) { errno = EINVAL; return -1L; }
	return static_cast<long>(r);
}

extern "C" long _tell(int fd) { return _lseek(fd, 0, SEEK_CUR); }

extern "C" int _eof(int fd)
{
	struct stat st;
	if (fstat(fd, &st) != 0) { errno = EBADF; return -1; }
	off_t const pos = lseek(fd, 0, SEEK_CUR);
	if (pos < 0) return -1;
	return pos >= st.st_size ? 1 : 0;
}

extern "C" int _isnan(double x) { return isnan(x) ? 1 : 0; }

extern "C" double _hypot(double x, double y) { return hypot(x, y); }

// MSVC C locale: only 'A'-'Z' / 'a'-'z' change; in place, returns str
extern "C" char *_strlwr(char *str)
{
	if (!str) { errno = EINVAL; return 0; }
	for (char *p = str; *p; ++p) if (*p >= 'A' && *p <= 'Z') *p = static_cast<char>(*p + ('a' - 'A'));
	return str;
}

extern "C" char *_strupr(char *str)
{
	if (!str) { errno = EINVAL; return 0; }
	for (char *p = str; *p; ++p) if (*p >= 'a' && *p <= 'z') *p = static_cast<char>(*p - ('a' - 'A'));
	return str;
}

// ======================================================================
// MSVC string/stdio/stdlib names (C linkage; moved from PlatformGlue.cpp)

// MSVC _stricmp: compares characters after tolower() (C locale). Folding to
// lower rather than upper matters for '[', '\\', ']', '^', '_', '`'.
extern "C" int _stricmp(const char *a, const char *b)
{
	int x, y;
	do
	{
		x = tolower(static_cast<unsigned char>(*a++));
		y = tolower(static_cast<unsigned char>(*b++));
	} while (x && x == y);
	return x - y;
}

extern "C" int _strnicmp(const char *a, const char *b, size_t count)
{
	if (!count)
		return 0;
	int x, y;
	do
	{
		x = tolower(static_cast<unsigned char>(*a++));
		y = tolower(static_cast<unsigned char>(*b++));
	} while (--count && x && x == y);
	return x - y;
}

extern "C" int _strcmpi(const char *a, const char *b) { return _stricmp(a, b); }
extern "C" int _stricoll(const char *a, const char *b) { return _stricmp(a, b); }   // "C" locale

extern "C" int _memicmp(const void *a, const void *b, size_t count)
{
	unsigned char const *p = static_cast<unsigned char const *>(a);
	unsigned char const *q = static_cast<unsigned char const *>(b);
	for (size_t i = 0; i < count; ++i)
	{
		int const x = tolower(p[i]), y = tolower(q[i]);
		if (x != y)
			return x - y;
	}
	return 0;
}

extern "C" char *_strdup(const char *s)
{
	if (!s) return 0;
	size_t const n = strlen(s) + 1;
	char *d = static_cast<char *>(malloc(n));
	if (d) memcpy(d, s, n);
	return d;
}

extern "C" char *_strrev(char *s)
{
	size_t const n = strlen(s);
	for (size_t i = 0; i < n / 2; ++i) { char t = s[i]; s[i] = s[n - 1 - i]; s[n - 1 - i] = t; }
	return s;
}

// MSVC _vsnprintf: writes at most count characters. If the output needs
// more than count characters it returns -1 and does not terminate; if it
// needs exactly count it returns count without a terminator.
extern "C" int _vsnprintf(char *buffer, size_t count, const char *format, va_list args)
{
	va_list measure;
	va_copy(measure, args);
	int const needed = vsnprintf(0, 0, format, measure);
	va_end(measure);
	if (needed < 0)
		return -1;
	if (static_cast<size_t>(needed) < count)
		return vsnprintf(buffer, count, format, args);
	char *const temp = static_cast<char *>(malloc(static_cast<size_t>(needed) + 1));
	if (!temp)
		return -1;
	int const written = vsnprintf(temp, static_cast<size_t>(needed) + 1, format, args);
	if (written >= 0 && count)
		memcpy(buffer, temp, count);
	free(temp);
	if (written < 0)
		return -1;
	return static_cast<size_t>(needed) == count ? needed : -1;
}

extern "C" int _snprintf(char *buffer, size_t count, const char *format, ...)
{
	va_list a; va_start(a, format); int const r = _vsnprintf(buffer, count, format, a); va_end(a); return r;
}

extern "C" int _vscprintf(const char *format, va_list args)
{
	if (!format) { errno = EINVAL; return -1; }
	return vsnprintf(0, 0, format, args);
}

extern "C" int _scprintf(const char *format, ...)
{
	va_list a; va_start(a, format); int const r = _vscprintf(format, a); va_end(a); return r;
}

// MSVC _itoa family: radix 2..36, lower-case digits; a '-' sign only in
// radix 10 for the signed forms, otherwise the bits are taken as unsigned.
static char *toNarrow(unsigned long long v, bool negative, char *buf, int radix)
{
	if (!buf) { errno = EINVAL; return 0; }
	if (radix < 2 || radix > 36) { errno = EINVAL; buf[0] = 0; return buf; }
	char tmp[72];
	int n = 0;
	do { int const d = static_cast<int>(v % static_cast<unsigned>(radix)); tmp[n++] = static_cast<char>(d < 10 ? '0' + d : 'a' + d - 10); v /= static_cast<unsigned>(radix); } while (v);
	char *p = buf;
	if (negative) *p++ = '-';
	while (n) *p++ = tmp[--n];
	*p = 0;
	return buf;
}
extern "C" char *_itoa(int v, char *buf, int radix)
{ return (radix == 10 && v < 0) ? toNarrow(0ull - static_cast<unsigned long long>(static_cast<long long>(v)), true, buf, radix) : toNarrow(static_cast<unsigned int>(v), false, buf, radix); }
extern "C" char *_ltoa(long v, char *buf, int radix) { return _itoa(static_cast<int>(v), buf, radix); }   // long is 32-bit on Win64
extern "C" char *_ultoa(unsigned long v, char *buf, int radix) { return toNarrow(v, false, buf, radix); }
extern "C" char *_i64toa(long long v, char *buf, int radix)
{ return (radix == 10 && v < 0) ? toNarrow(0ull - static_cast<unsigned long long>(v), true, buf, radix) : toNarrow(static_cast<unsigned long long>(v), false, buf, radix); }
extern "C" char *_ui64toa(unsigned long long v, char *buf, int radix) { return toNarrow(v, false, buf, radix); }
extern "C" long long _atoi64(const char *s) { return strtoll(s, 0, 10); }

// MSVC _gcvt: ndigit significant digits, %g style with msvcr120's
// three-digit exponent; the result always carries a decimal point
// (MSDN: _gcvt(-3.1415e5, 7) -> "-314150.").
extern "C" char *_gcvt(double value, int digits, char *buffer)
{
	if (!buffer) { errno = EINVAL; return 0; }
	if (digits < 0) { errno = ERANGE; return 0; }
	char tmp[400];
	int n = snprintf(tmp, sizeof(tmp), "%.*g", digits, value);
	if (n < 0 || n >= static_cast<int>(sizeof(tmp)) - 4) { buffer[0] = 0; return buffer; }
	if (isfinite(value))
	{
		char *e = strchr(tmp, 'e');
		if (e && (e[1] == '+' || e[1] == '-'))
		{
			size_t const have = strlen(e + 2);
			if (have < 3) { memmove(e + 2 + (3 - have), e + 2, have + 1); memset(e + 2, '0', 3 - have); }
		}
		if (!strchr(tmp, '.'))
		{
			e = strchr(tmp, 'e');
			size_t const at = e ? static_cast<size_t>(e - tmp) : strlen(tmp);
			memmove(tmp + at + 1, tmp + at, strlen(tmp + at) + 1);
			tmp[at] = '.';
		}
	}
	strcpy(buffer, tmp);
	return buffer;
}

extern "C" int _finite(double x) { return isfinite(x) ? 1 : 0; }

// ======================================================================
// sys/timeb.h

extern "C" DWORD GetTimeZoneInformation(LPTIME_ZONE_INFORMATION info);

extern "C" void _ftime64(struct _timeb *t)
{
	struct timespec ts;
	clock_gettime(CLOCK_REALTIME, &ts);
	TIME_ZONE_INFORMATION tz;
	DWORD const id = GetTimeZoneInformation(&tz);
	t->time = ts.tv_sec;
	t->millitm = static_cast<unsigned short>(ts.tv_nsec / 1000000);
	t->timezone = static_cast<short>(tz.Bias + tz.StandardBias);
	t->dstflag = static_cast<short>(id == TIME_ZONE_ID_DAYLIGHT);
}
extern "C" void _ftime(struct _timeb *t) { _ftime64(t); }
extern "C" int _ftime_s(struct _timeb *t)
{
	if (!t) { errno = EINVAL; return EINVAL; }
	_ftime64(t);
	return 0;
}

// ----------------------------------------------------------------------
#ifndef STRUNCATE
#define STRUNCATE 80
#endif
// Secure CRT string copies (msvcr120). Divergence: MSVC calls the invalid
// parameter handler (which terminates by default) after clearing dest; here
// the error code is returned with dest cleared, and the event is logged.

namespace
{
	errno_t secureFail(char *dest, size_t size, errno_t code, const char *what)
	{
		if (dest && size && size != static_cast<size_t>(-1))
			dest[0] = '\0';
		fprintf(stderr, "[crt] %s: invalid parameter (%s)\n", what, code == ERANGE ? "buffer too small" : "null or zero size");
		errno = code;
		return code;
	}
}

extern "C" errno_t strcpy_s(char *dest, size_t size, const char *src)
{
	if (!dest || !size) return secureFail(0, 0, EINVAL, "strcpy_s");
	if (!src) return secureFail(dest, size, EINVAL, "strcpy_s");
	size_t const n = strlen(src);
	if (n >= size) return secureFail(dest, size, ERANGE, "strcpy_s");
	memcpy(dest, src, n + 1);
	return 0;
}

extern "C" errno_t strncpy_s(char *dest, size_t size, const char *src, size_t count)
{
	if (!dest && !size && !count) return 0;
	if (!dest || !size) return secureFail(0, 0, EINVAL, "strncpy_s");
	if (!count) { dest[0] = '\0'; return 0; }
	if (!src) return secureFail(dest, size, EINVAL, "strncpy_s");
	size_t n = 0;
	while (n < count && src[n] && (count != _TRUNCATE || n < size - 1)) ++n;
	if (count == _TRUNCATE && src[n] && n == size - 1)
	{
		memcpy(dest, src, n); dest[n] = '\0';
		return STRUNCATE;
	}
	if (n >= size) return secureFail(dest, size, ERANGE, "strncpy_s");
	memcpy(dest, src, n); dest[n] = '\0';
	return 0;
}

extern "C" errno_t strcat_s(char *dest, size_t size, const char *src)
{
	if (!dest || !size) return secureFail(0, 0, EINVAL, "strcat_s");
	if (!src) return secureFail(dest, size, EINVAL, "strcat_s");
	size_t const have = strnlen(dest, size);
	if (have == size) return secureFail(dest, size, EINVAL, "strcat_s");   // dest unterminated
	size_t const n = strlen(src);
	if (have + n >= size) return secureFail(dest, size, ERANGE, "strcat_s");
	memcpy(dest + have, src, n + 1);
	return 0;
}

// fopen_s (msvcr120): 0 and the stream on success; on failure *file is NULL and the errno value is returned.
// Null arguments return EINVAL (MSVC first calls the invalid parameter handler; logged here, as secureFail does).
// MSVC opens without sharing; the browser file layer has no concurrent opener, so plain fopen is equivalent.
extern "C" errno_t fopen_s(FILE **file, const char *name, const char *mode)
{
	if (!file) { fprintf(stderr, "[crt] fopen_s: invalid parameter (null or zero size)\n"); errno = EINVAL; return EINVAL; }
	*file = 0;
	if (!name || !mode) { fprintf(stderr, "[crt] fopen_s: invalid parameter (null or zero size)\n"); errno = EINVAL; return EINVAL; }
	*file = fopen(name, mode);
	return *file ? 0 : errno;
}

#if defined(__wasm64__)
// ----------------------------------------------------------------------
// wasm64 (LP64): MSVC x64 (LLP64) 32-bit long semantics for the CRT conversions bound by WasmCrtNames.h.
// strtoll/strtoull do the parsing (strtol/strtoul themselves are the bound names in this TU too).

extern "C" long swg_crt_strtol32(const char *str, char **end, int base)
{
	int const savedErrno = errno;
	errno = 0;
	char *e = 0;
	long long const v = strtoll(str, &e, base);
	int const parseErrno = errno;
	errno = savedErrno;
	if (end) *end = e;
	if (parseErrno == ERANGE || v > 2147483647LL) { errno = ERANGE; return v < 0 ? -2147483647L - 1 : 2147483647L; }
	if (v < -2147483647LL - 1) { errno = ERANGE; return -2147483647L - 1; }
	if (parseErrno) errno = parseErrno;
	return static_cast<long>(v);
}

extern "C" unsigned long swg_crt_strtoul32(const char *str, char **end, int base)
{
	const char *p = str;
	while (isspace(static_cast<unsigned char>(*p))) ++p;
	bool const negative = (*p == '-');
	if (*p == '-' || *p == '+') ++p;
	if (*p == '-' || *p == '+' || isspace(static_cast<unsigned char>(*p)))   // one sign, digits follow at once (MSVC)
	{
		if (end) *end = const_cast<char *>(str);
		return 0;
	}
	int const savedErrno = errno;
	errno = 0;
	char *e = 0;
	unsigned long long const v = strtoull(p, &e, base);
	int const parseErrno = errno;
	errno = savedErrno;
	if (e == p) { if (end) *end = const_cast<char *>(str); if (parseErrno) errno = parseErrno; return 0; }
	if (end) *end = e;
	if (parseErrno == ERANGE || v > 0xFFFFFFFFull) { errno = ERANGE; return 0xFFFFFFFFul; }
	unsigned int const r = static_cast<unsigned int>(v);
	return negative ? static_cast<unsigned int>(0u - r) : r;
}

extern "C" long swg_crt_atol32(const char *str)
{
	// VS2013 CRT atox.c: skip spaces, one optional sign, accumulate decimal digits in a 32-bit long (wraps).
	const unsigned char *p = reinterpret_cast<const unsigned char *>(str);
	while (isspace(*p)) ++p;
	unsigned char const sign = *p;
	if (sign == '-' || sign == '+') ++p;
	unsigned int total = 0;
	while (*p >= '0' && *p <= '9') total = 10u * total + static_cast<unsigned int>(*p++ - '0');
	if (sign == '-') total = 0u - total;
	return static_cast<long>(static_cast<int>(total));
}

extern "C" long swg_crt_labs32(long value)
{
	unsigned int const v = static_cast<unsigned int>(value);   // the native 32-bit long
	int const i = static_cast<int>(v);
	return static_cast<long>(i < 0 ? static_cast<int>(0u - v) : i);
}
#endif
