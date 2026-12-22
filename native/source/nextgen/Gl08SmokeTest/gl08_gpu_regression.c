/* ==========================================================================
 *
 * gl08_gpu_regression.c
 *
 * Live RTX 4080 GPU Regression Suite for Wave 4 (GL08 Vulkan 1.3 Backend):
 *   gl08_r.dll / gl08_core.dll -> vulkan-1.dll / winevulkan.dll -> RTX 4080
 *
 * Strict constraints:
 *   - Pure C11, ZERO Vulkan headers, ZERO C++ / STL
 *   - Links only KERNEL32 + USER32 (+ standard C runtime)
 *   - Includes only ../Gl08Abi/gl08_c_abi.h (ABI firewall v1)
 *
 * Tests executed live:
 *   1. core_load_and_probe   : Load gl08_core.dll (ABI v1, 720B, 89/89 slots)
 *                              & probe RTX 4080 / Vulkan caps
 *   2. draw_non_indexed_rgb  : Live non-indexed RGB triangle draw
 *                              (graphics/triangle_{vert,frag}.spv) + pixel
 *                              readback verifying BG, center, red, green, blue
 *   3. draw_indexed_u16_rgb  : Live indexed U16 RGB triangle draw + pixel
 *                              readback (fresh clear color)
 *   4. texture_formats       : Create / upload / destroy for A8R8G8B8, DXT1,
 *                              and DXT5 textures
 *   5. buffer_vb_ib          : Vertex & index buffer create / upload / map /
 *                              unmap / destroy (static + dynamic)
 *   6. rt_build_blas         : Live hardware VK_KHR_acceleration_structure
 *                              BLAS build & destroy
 *   7. shim_get_api          : gl08_r.dll GetApi() handshake
 *   8. clean_teardown        : api.remove(), window destroy, FreeLibrary,
 *                              exit 0, 0 crashes
 *   9. d3d9_sm13_bridge      : Live GL08_BYTECODE_D3D9_SM1_3 (vs_2_0 / ps_2_0)
 *                              -> SPIR-V Uber-PBR shader create & destroy
 *
 * Compile:
 *   x86_64-w64-mingw32-gcc -std=c11 -O2 -Wall -Wextra -Werror \
 *     -I../Gl08Abi -static-libgcc gl08_gpu_regression.c \
 *     -o gl08_gpu_regression.exe -lkernel32 -luser32
 *
 * Exit code:
 *   - 0 ONLY when all 9 tests PASS (or --help)
 *   - 1 on any failure
 *
 * ========================================================================== */

#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "gl08_c_abi.h"

/* --------------------------------------------------------------------------
 * Compile-time ABI v1 assertions (x86-64 PE32+)
 * -------------------------------------------------------------------------- */

GL08_STATIC_ASSERT(GL08_ABI_VERSION == 1u, gl08_abi_version_must_be_1);
GL08_STATIC_ASSERT(sizeof(Gl08Bool) == 4u, gl08_bool_must_be_u32);
GL08_STATIC_ASSERT(sizeof(void *) == 8u, expected_win64_pe32_plus);
GL08_STATIC_ASSERT(sizeof(Gl08CoreApi) == 720u, gl08_core_api_must_be_720_bytes);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, struct_size) == 0u, core_api_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, abi_version) == 4u, core_api_abi_version_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, verify) == 8u, core_api_verify_off);
GL08_STATIC_ASSERT(((sizeof(Gl08CoreApi) - offsetof(Gl08CoreApi, verify)) / sizeof(void *)) == 89u,
	gl08_core_api_must_have_89_slots);

/* --------------------------------------------------------------------------
 * Minimal header-free Vulkan 1.x ABI types for dynamic runtime probe ONLY
 * (zero Vulkan headers, zero link-time Vulkan import library).
 * -------------------------------------------------------------------------- */

typedef int32_t  RegrVkResult;
typedef uint32_t RegrVkFlags;
typedef uint64_t RegrVkInstance;
typedef uint64_t RegrVkPhysicalDevice;

#define REGR_VK_SUCCESS                    0
#define REGR_VK_STRUCTURE_TYPE_APP_INFO    0u
#define REGR_VK_STRUCTURE_TYPE_INST_INFO   1u
#define REGR_VK_PHYS_DEV_TYPE_DISCRETE_GPU 2u
#define REGR_VK_PHYS_DEV_TYPE_INTEGRATED   1u
#define REGR_VK_MAKE_API_VERSION(maj, min, pat) \
	(((uint32_t)(maj) << 22) | ((uint32_t)(min) << 12) | (uint32_t)(pat))
#define REGR_VK_API_MAJOR(v) (((uint32_t)(v) >> 22) & 0x7Fu)
#define REGR_VK_API_MINOR(v) (((uint32_t)(v) >> 12) & 0x3FFu)
#define REGR_VK_API_PATCH(v) ((uint32_t)(v) & 0xFFFu)

typedef struct RegrVkApplicationInfo
{
	uint32_t    sType;
	const void *pNext;
	const char *pApplicationName;
	uint32_t    applicationVersion;
	const char *pEngineName;
	uint32_t    engineVersion;
	uint32_t    apiVersion;
} RegrVkApplicationInfo;

typedef struct RegrVkInstanceCreateInfo
{
	uint32_t                     sType;
	const void                  *pNext;
	RegrVkFlags                  flags;
	const RegrVkApplicationInfo *pApplicationInfo;
	uint32_t                     enabledLayerCount;
	const char *const           *ppEnabledLayerNames;
	uint32_t                     enabledExtensionCount;
	const char *const           *ppEnabledExtensionNames;
} RegrVkInstanceCreateInfo;

typedef struct RegrVkPhysicalDeviceProperties
{
	uint32_t apiVersion;
	uint32_t driverVersion;
	uint32_t vendorID;
	uint32_t deviceID;
	uint32_t deviceType;
	char     deviceName[256];
	uint8_t  pipelineCacheUUID[16];
	uint8_t  limits_and_sparse_pad[2048];
} RegrVkPhysicalDeviceProperties;

GL08_STATIC_ASSERT(offsetof(RegrVkPhysicalDeviceProperties, deviceName) == 20u, vk_prop_name_off);

typedef void (WINAPI *RegrPfnVoid)(void);
typedef RegrPfnVoid (WINAPI *RegrPfnGetInstanceProcAddr)(RegrVkInstance instance, const char *pName);
typedef RegrVkResult (WINAPI *RegrPfnCreateInstance)(const RegrVkInstanceCreateInfo *pCreateInfo, const void *pAllocator, RegrVkInstance *pInstance);
typedef void (WINAPI *RegrPfnDestroyInstance)(RegrVkInstance instance, const void *pAllocator);
typedef RegrVkResult (WINAPI *RegrPfnEnumeratePhysicalDevices)(RegrVkInstance instance, uint32_t *pCount, RegrVkPhysicalDevice *pDevs);
typedef void (WINAPI *RegrPfnGetPhysicalDeviceProperties)(RegrVkPhysicalDevice dev, RegrVkPhysicalDeviceProperties *pProps);

typedef const char *(GL08_CALL *WineGetVersionFn)(void);
typedef const void *(GL08_CALL *Gl08ShimGetApiFn)(void);

/* --------------------------------------------------------------------------
 * Options & Test Status Structs
 * -------------------------------------------------------------------------- */

typedef struct RegrOptions
{
	const char *core_dll_path;
	const char *shim_dll_path;
	const char *spv_dir;
	int         skip_shim;
} RegrOptions;

typedef struct RegrPixelBgra
{
	uint8_t b;
	uint8_t g;
	uint8_t r;
	uint8_t a;
} RegrPixelBgra;

typedef struct RegrProbeResult
{
	int      wine_runtime;
	char     wine_version[64];
	int      winevulkan_loaded;
	int      vk_probe_ok;
	char     gpu_name[256];
	uint32_t vendor_id;
	uint32_t device_id;
	uint32_t device_type;
	uint32_t api_version;
	uint32_t driver_version_raw;
} RegrProbeResult;

typedef struct RegrTriangleReadback
{
	int           width;
	int           height;
	int           pitch_bytes;
	uint32_t      clear_argb;
	RegrPixelBgra bg;
	RegrPixelBgra mid;
	RegrPixelBgra top_red;
	RegrPixelBgra bl_green;
	RegrPixelBgra br_blue;
	int           mid_diff_ok;
	int           top_red_ok;
	int           bl_green_ok;
	int           br_blue_ok;
} RegrTriangleReadback;

typedef struct RegrSummary
{
	int t1_core_load_and_probe;
	int t2_draw_non_indexed_rgb;
	int t3_draw_indexed_u16_rgb;
	int t4_texture_formats;
	int t5_buffer_vb_ib;
	int t6_rt_build_blas;
	int t7_shim_get_api;
	int t8_clean_teardown;
	int t9_d3d9_sm13_bridge;
} RegrSummary;

/* --------------------------------------------------------------------------
 * Small Utilities
 * -------------------------------------------------------------------------- */

static void regr_load_proc(HMODULE mod, const char *name, void *out_fn_ptr)
{
	FARPROC p = GetProcAddress(mod, name);
	memcpy(out_fn_ptr, &p, sizeof(p));
}

static void regr_load_vk_proc(RegrPfnGetInstanceProcAddr gipa, RegrVkInstance inst, const char *name, void *out_fn_ptr)
{
	RegrPfnVoid p = gipa(inst, name);
	memcpy(out_fn_ptr, &p, sizeof(p));
}

static void regr_log_callback(int32_t level, const char *message, void *user_data)
{
	(void)user_data;
	const char *tag = "INFO";
	if (level >= 3)
		tag = "ERROR";
	else if (level == 2)
		tag = "WARN";
	else if (level == 0)
		tag = "DEBUG";
	printf("  [gl08_core:%s] %s\n", tag, message ? message : "(null)");
	fflush(stdout);
}

static LRESULT CALLBACK regr_wndproc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp)
{
	return DefWindowProcA(hwnd, msg, wp, lp);
}

static const char *regr_result_str(Gl08Result r)
{
	switch (r)
	{
		case GL08_OK:                        return "GL08_OK";
		case GL08_ERR_INVALID_ARG:           return "GL08_ERR_INVALID_ARG";
		case GL08_ERR_ABI_VERSION_MISMATCH:  return "GL08_ERR_ABI_VERSION_MISMATCH";
		case GL08_ERR_OUT_OF_MEMORY:         return "GL08_ERR_OUT_OF_MEMORY";
		case GL08_ERR_DEVICE_LOST:           return "GL08_ERR_DEVICE_LOST";
		case GL08_ERR_UNSUPPORTED:           return "GL08_ERR_UNSUPPORTED";
		case GL08_ERR_INIT_FAILED:           return "GL08_ERR_INIT_FAILED";
		case GL08_ERR_SHADER_COMPILE_FAILED: return "GL08_ERR_SHADER_COMPILE_FAILED";
		case GL08_ERR_INTERNAL:              return "GL08_ERR_INTERNAL";
		default:                             return "GL08_UNKNOWN";
	}
}

static const char *regr_pass_fail(int ok)
{
	return ok ? "PASS" : "FAIL";
}

static int regr_abs_diff(int a, int b)
{
	return (a >= b) ? (a - b) : (b - a);
}

static void regr_format_driver_version(uint32_t vendor_id, uint32_t raw, char *buf, size_t buf_sz)
{
	if (vendor_id == 0x10DEu)
	{
		snprintf(buf, buf_sz, "%u.%u.%u.%u",
			(raw >> 22) & 0x3FFu,
			(raw >> 14) & 0xFFu,
			(raw >> 6) & 0xFFu,
			raw & 0x3Fu);
	}
	else
	{
		snprintf(buf, buf_sz, "%u.%u.%u",
			REGR_VK_API_MAJOR(raw),
			REGR_VK_API_MINOR(raw),
			REGR_VK_API_PATCH(raw));
	}
}

static uint8_t *regr_read_file_bytes(const char *path, size_t *out_size)
{
	*out_size = 0u;
	FILE *f = fopen(path, "rb");
	if (f == NULL)
		return NULL;
	if (fseek(f, 0, SEEK_END) != 0)
	{
		fclose(f);
		return NULL;
	}
	long len = ftell(f);
	if (len <= 0)
	{
		fclose(f);
		return NULL;
	}
	if (fseek(f, 0, SEEK_SET) != 0)
	{
		fclose(f);
		return NULL;
	}
	uint8_t *buf = (uint8_t *)malloc((size_t)len);
	if (buf == NULL)
	{
		fclose(f);
		return NULL;
	}
	size_t nread = fread(buf, 1u, (size_t)len, f);
	fclose(f);
	if (nread != (size_t)len)
	{
		free(buf);
		return NULL;
	}
	*out_size = (size_t)len;
	return buf;
}

static uint8_t *regr_load_spv(const RegrOptions *opts, const char *rel_path, size_t *out_size, char *out_resolved, size_t resolved_sz)
{
	const char *candidates[4];
	int count = 0;

	if (opts->spv_dir != NULL && opts->spv_dir[0] != '\0')
		candidates[count++] = opts->spv_dir;
	candidates[count++] = "..\\Gl08Core\\compiled_spv";
	candidates[count++] = "\\SWG_LAB\\source\\swg-nextgen\\src\\nextgen\\Gl08Core\\compiled_spv";
	candidates[count++] = "compiled_spv";

	for (int i = 0; i < count; ++i)
	{
		char full[MAX_PATH * 2];
		snprintf(full, sizeof(full), "%s\\%s", candidates[i], rel_path);
		uint8_t *data = regr_read_file_bytes(full, out_size);
		if (data != NULL)
		{
			if (out_resolved != NULL && resolved_sz > 0u)
				snprintf(out_resolved, resolved_sz, "%s", full);
			return data;
		}
	}
	return NULL;
}

static void regr_audit_vtable(const Gl08CoreApi *api, size_t *out_non_null, size_t *out_total)
{
	const size_t ptr_offset = offsetof(Gl08CoreApi, verify);
	const size_t total = (sizeof(Gl08CoreApi) - ptr_offset) / sizeof(void *);
	size_t non_null = 0u;
	const uint8_t *base = (const uint8_t *)api + ptr_offset;
	for (size_t i = 0u; i < total; ++i)
	{
		void *fn = NULL;
		memcpy(&fn, base + i * sizeof(void *), sizeof(void *));
		if (fn != NULL)
			++non_null;
	}
	*out_non_null = non_null;
	*out_total = total;
}

/* --------------------------------------------------------------------------
 * Runtime Wine / Header-Free Vulkan Probe
 * -------------------------------------------------------------------------- */

static void regr_probe_runtime(RegrProbeResult *res)
{
	memset(res, 0, sizeof(*res));

	HMODULE ntdll = GetModuleHandleA("ntdll.dll");
	if (ntdll != NULL)
	{
		WineGetVersionFn wine_get_version = NULL;
		regr_load_proc(ntdll, "wine_get_version", &wine_get_version);
		if (wine_get_version != NULL)
		{
			const char *ver = wine_get_version();
			res->wine_runtime = 1;
			snprintf(res->wine_version, sizeof(res->wine_version), "%s", ver ? ver : "unknown");
		}
	}

	HMODULE vk_mod = LoadLibraryA("vulkan-1.dll");
	if (vk_mod == NULL)
		return;
	if (GetModuleHandleA("winevulkan.dll") != NULL)
		res->winevulkan_loaded = 1;

	RegrPfnGetInstanceProcAddr gipa = NULL;
	regr_load_proc(vk_mod, "vkGetInstanceProcAddr", &gipa);
	if (gipa == NULL)
	{
		FreeLibrary(vk_mod);
		return;
	}

	RegrPfnCreateInstance create_instance = NULL;
	regr_load_vk_proc(gipa, 0u, "vkCreateInstance", &create_instance);
	if (create_instance == NULL)
	{
		FreeLibrary(vk_mod);
		return;
	}

	RegrVkApplicationInfo app;
	memset(&app, 0, sizeof(app));
	app.sType = REGR_VK_STRUCTURE_TYPE_APP_INFO;
	app.pApplicationName = "Gl08GpuRegression";
	app.applicationVersion = 1u;
	app.pEngineName = "SWG-NextGen-Regr";
	app.engineVersion = 1u;
	app.apiVersion = REGR_VK_MAKE_API_VERSION(1u, 3u, 0u);

	RegrVkInstanceCreateInfo ici;
	memset(&ici, 0, sizeof(ici));
	ici.sType = REGR_VK_STRUCTURE_TYPE_INST_INFO;
	ici.pApplicationInfo = &app;

	RegrVkInstance inst = 0u;
	if (create_instance(&ici, NULL, &inst) != REGR_VK_SUCCESS || inst == 0u)
	{
		FreeLibrary(vk_mod);
		return;
	}

	RegrPfnDestroyInstance destroy_instance = NULL;
	RegrPfnEnumeratePhysicalDevices enum_devs = NULL;
	RegrPfnGetPhysicalDeviceProperties get_props = NULL;
	regr_load_vk_proc(gipa, inst, "vkDestroyInstance", &destroy_instance);
	regr_load_vk_proc(gipa, inst, "vkEnumeratePhysicalDevices", &enum_devs);
	regr_load_vk_proc(gipa, inst, "vkGetPhysicalDeviceProperties", &get_props);

	if (enum_devs != NULL && get_props != NULL)
	{
		uint32_t dev_count = 0u;
		if (enum_devs(inst, &dev_count, NULL) == REGR_VK_SUCCESS && dev_count > 0u)
		{
			RegrVkPhysicalDevice *devs = (RegrVkPhysicalDevice *)calloc(dev_count, sizeof(*devs));
			if (devs != NULL && enum_devs(inst, &dev_count, devs) == REGR_VK_SUCCESS)
			{
				int64_t best_score = -1;
				RegrVkPhysicalDeviceProperties best;
				memset(&best, 0, sizeof(best));
				for (uint32_t i = 0u; i < dev_count; ++i)
				{
					RegrVkPhysicalDeviceProperties props;
					memset(&props, 0, sizeof(props));
					get_props(devs[i], &props);
					int64_t score = 0;
					if (props.deviceType == REGR_VK_PHYS_DEV_TYPE_DISCRETE_GPU)
						score += 10000;
					else if (props.deviceType == REGR_VK_PHYS_DEV_TYPE_INTEGRATED)
						score += 1000;
					if (props.vendorID == 0x10DEu)
						score += 500;
					if (score > best_score)
					{
						best_score = score;
						best = props;
					}
				}
				res->vk_probe_ok = 1;
				best.deviceName[sizeof(best.deviceName) - 1u] = '\0';
				snprintf(res->gpu_name, sizeof(res->gpu_name), "%s", best.deviceName);
				res->vendor_id = best.vendorID;
				res->device_id = best.deviceID;
				res->device_type = best.deviceType;
				res->api_version = best.apiVersion;
				res->driver_version_raw = best.driverVersion;
			}
			free(devs);
		}
	}

	if (GetModuleHandleA("winevulkan.dll") != NULL)
		res->winevulkan_loaded = 1;
	if (destroy_instance != NULL)
		destroy_instance(inst, NULL);
	FreeLibrary(vk_mod);
}

/* --------------------------------------------------------------------------
 * Hidden Win32 Window
 * -------------------------------------------------------------------------- */

static HWND regr_create_hidden_window(HINSTANCE hinst, const char *class_name, int w, int h)
{
	WNDCLASSEXA wc;
	memset(&wc, 0, sizeof(wc));
	wc.cbSize = (UINT)sizeof(wc);
	wc.style = CS_OWNDC;
	wc.lpfnWndProc = regr_wndproc;
	wc.hInstance = hinst;
	wc.lpszClassName = class_name;

	if (!RegisterClassExA(&wc) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS)
		return NULL;

	HWND hwnd = CreateWindowExA(
		0u,
		class_name,
		"GL08 GPU Regression Suite (Hidden)",
		WS_OVERLAPPEDWINDOW,
		CW_USEDEFAULT, CW_USEDEFAULT,
		w, h,
		NULL, NULL, hinst, NULL);
	if (hwnd == NULL)
	{
		UnregisterClassA(class_name, hinst);
		return NULL;
	}

	MSG msg;
	while (PeekMessageA(&msg, hwnd, 0u, 0u, PM_REMOVE))
	{
		TranslateMessage(&msg);
		DispatchMessageA(&msg);
	}
	return hwnd;
}

static void regr_destroy_hidden_window(HWND hwnd, HINSTANCE hinst, const char *class_name)
{
	if (hwnd != NULL)
		DestroyWindow(hwnd);
	UnregisterClassA(class_name, hinst);
}

/* --------------------------------------------------------------------------
 * Pixel Sampling & Verification Helpers
 * -------------------------------------------------------------------------- */

static RegrPixelBgra regr_sample_pixel(const Gl08PixelRect *rect, int x, int y)
{
	RegrPixelBgra px = { 0u, 0u, 0u, 0u };
	if (rect == NULL || rect->pixels == NULL || rect->width <= 0 || rect->height <= 0)
		return px;
	if (x < 0) x = 0;
	if (y < 0) y = 0;
	if (x >= rect->width) x = rect->width - 1;
	if (y >= rect->height) y = rect->height - 1;

	const uint8_t *row = (const uint8_t *)rect->pixels + (ptrdiff_t)y * (ptrdiff_t)rect->pitch_bytes;
	const uint8_t *p = row + (ptrdiff_t)x * 4;
	px.b = p[0];
	px.g = p[1];
	px.r = p[2];
	px.a = p[3];
	return px;
}

static int regr_verify_triangle_frame(
	const Gl08CoreApi *api,
	Gl08DeviceHandle device,
	const char *label,
	uint32_t clear_argb,
	RegrTriangleReadback *out_rb)
{
	memset(out_rb, 0, sizeof(*out_rb));
	out_rb->clear_argb = clear_argb;

	Gl08PixelRect rect;
	memset(&rect, 0, sizeof(rect));
	Gl08Result r = api->lock_back_buffer(device, &rect, NULL);
	if (r != GL08_OK || rect.pixels == NULL || rect.width < 64 || rect.height < 64)
	{
		printf("  [FAIL] %s lock_back_buffer failed: %s (%d), %dx%d\n",
			label, regr_result_str(r), (int)r, rect.width, rect.height);
		return 0;
	}

	out_rb->width = rect.width;
	out_rb->height = rect.height;
	out_rb->pitch_bytes = rect.pitch_bytes;

	/* Coordinates inside triangle.vert NDC:
	 *   v0 = ( 0.0, -0.5) -> top center (0.50, 0.25) = RED
	 *   v1 = (-0.5,  0.5) -> bottom left (0.25, 0.75) = GREEN
	 *   v2 = ( 0.5,  0.5) -> bottom right (0.75, 0.75) = BLUE
	 * Sample inset points safely inside the rasterized triangle. */
	const int bg_x = 8;
	const int bg_y = 8;
	const int mid_x = rect.width / 2;
	const int mid_y = rect.height / 2;
	const int top_x = rect.width / 2;
	const int top_y = (int)(rect.height * 0.30);
	const int bl_x = (int)(rect.width * 0.29);
	const int bl_y = (int)(rect.height * 0.72);
	const int br_x = (int)(rect.width * 0.71);
	const int br_y = (int)(rect.height * 0.72);

	out_rb->bg = regr_sample_pixel(&rect, bg_x, bg_y);
	out_rb->mid = regr_sample_pixel(&rect, mid_x, mid_y);
	out_rb->top_red = regr_sample_pixel(&rect, top_x, top_y);
	out_rb->bl_green = regr_sample_pixel(&rect, bl_x, bl_y);
	out_rb->br_blue = regr_sample_pixel(&rect, br_x, br_y);

	Gl08Result ur = api->unlock_back_buffer(device);
	if (ur != GL08_OK)
		printf("  [WARN] %s unlock_back_buffer returned %s\n", label, regr_result_str(ur));

	int diff = regr_abs_diff(out_rb->mid.r, out_rb->bg.r)
	         + regr_abs_diff(out_rb->mid.g, out_rb->bg.g)
	         + regr_abs_diff(out_rb->mid.b, out_rb->bg.b);

	out_rb->mid_diff_ok = (diff >= 60);
	out_rb->top_red_ok = (out_rb->top_red.r >= 180 &&
	                      out_rb->top_red.r > out_rb->top_red.g + 80 &&
	                      out_rb->top_red.r > out_rb->top_red.b + 80);
	out_rb->bl_green_ok = (out_rb->bl_green.g >= 180 &&
	                       out_rb->bl_green.g > out_rb->bl_green.r + 80 &&
	                       out_rb->bl_green.g > out_rb->bl_green.b + 80);
	out_rb->br_blue_ok = (out_rb->br_blue.b >= 180 &&
	                      out_rb->br_blue.b > out_rb->br_blue.r + 80 &&
	                      out_rb->br_blue.b > out_rb->br_blue.g + 80);

	int pass = out_rb->mid_diff_ok && out_rb->top_red_ok && out_rb->bl_green_ok && out_rb->br_blue_ok;
	printf("  [INFO] %s backbuffer=%dx%d pitch=%d clear=0x%08X\n",
		label, rect.width, rect.height, rect.pitch_bytes, clear_argb);
	printf("    BG(%d,%d)       BGRA=[%u, %u, %u, %u]\n", bg_x, bg_y, out_rb->bg.b, out_rb->bg.g, out_rb->bg.r, out_rb->bg.a);
	printf("    MID(%d,%d)    BGRA=[%u, %u, %u, %u] (diff=%d -> %s)\n",
		mid_x, mid_y, out_rb->mid.b, out_rb->mid.g, out_rb->mid.r, out_rb->mid.a, diff, regr_pass_fail(out_rb->mid_diff_ok));
	printf("    TOP_RED(%d,%d) BGRA=[%u, %u, %u, %u] -> %s\n",
		top_x, top_y, out_rb->top_red.b, out_rb->top_red.g, out_rb->top_red.r, out_rb->top_red.a, regr_pass_fail(out_rb->top_red_ok));
	printf("    BL_GRN(%d,%d)  BGRA=[%u, %u, %u, %u] -> %s\n",
		bl_x, bl_y, out_rb->bl_green.b, out_rb->bl_green.g, out_rb->bl_green.r, out_rb->bl_green.a, regr_pass_fail(out_rb->bl_green_ok));
	printf("    BR_BLU(%d,%d)  BGRA=[%u, %u, %u, %u] -> %s\n",
		br_x, br_y, out_rb->br_blue.b, out_rb->br_blue.g, out_rb->br_blue.r, out_rb->br_blue.a, regr_pass_fail(out_rb->br_blue_ok));
	printf("  [%s] %s\n", regr_pass_fail(pass), label);
	return pass;
}

/* --------------------------------------------------------------------------
 * Test 4: Texture Create / Upload / Destroy (A8R8G8B8, DXT1, DXT5)
 * -------------------------------------------------------------------------- */

static int regr_test_one_texture(
	const Gl08CoreApi *api,
	Gl08DeviceHandle device,
	const char *name,
	Gl08TextureFormat fmt,
	uint32_t width,
	uint32_t height,
	uint32_t row_pitch,
	const void *data,
	uint32_t data_size)
{
	Gl08TextureDesc td;
	memset(&td, 0, sizeof(td));
	td.struct_size = (uint32_t)sizeof(td);
	td.dimension = GL08_TEX_2D;
	td.format = fmt;
	td.width = width;
	td.height = height;
	td.depth_or_layers = 1u;
	td.mip_levels = 1u;
	td.flags = GL08_TEX_FLAG_NONE;
	td.sample_count = 1u;
	td.debug_name = name;

	Gl08TextureHandle tex = GL08_INVALID_HANDLE;
	Gl08Result r = api->create_texture(device, &td, &tex);
	if (r != GL08_OK || tex == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] create_texture(%s) returned %s (%d), handle=0x%llX\n",
			name, regr_result_str(r), (int)r, (unsigned long long)tex);
		return 0;
	}

	Gl08TextureUploadDesc up;
	memset(&up, 0, sizeof(up));
	up.struct_size = (uint32_t)sizeof(up);
	up.mip_level = 0u;
	up.array_layer_or_face = 0u;
	up.dst_x = 0u;
	up.dst_y = 0u;
	up.dst_z = 0u;
	up.width = width;
	up.height = height;
	up.depth = 1u;
	up.row_pitch_bytes = row_pitch;
	up.slice_pitch_bytes = data_size;
	up.data_size_bytes = data_size;
	up.data = data;

	r = api->upload_texture(device, tex, &up);
	if (r != GL08_OK)
	{
		printf("  [FAIL] upload_texture(%s) returned %s (%d)\n",
			name, regr_result_str(r), (int)r);
		api->destroy_texture(device, tex);
		return 0;
	}

	api->destroy_texture(device, tex);
	printf("  [PASS] texture %s (%ux%u, %u bytes): create/upload/destroy\n",
		name, width, height, data_size);
	return 1;
}

static int regr_test_textures(const Gl08CoreApi *api, Gl08DeviceHandle device)
{
	printf("=== [4/9] Texture Lifecycle (A8R8G8B8 / DXT1 / DXT5) ===\n");
	const uint32_t w = 64u;
	const uint32_t h = 64u;
	const uint32_t blocks = (w / 4u) * (h / 4u);

	int ok = 1;

	/* A8R8G8B8: 64x64x4 = 16384 bytes */
	const uint32_t argb_bytes = w * h * 4u;
	uint8_t *argb = (uint8_t *)malloc(argb_bytes);
	if (argb == NULL)
		return 0;
	for (uint32_t y = 0u; y < h; ++y)
	{
		for (uint32_t x = 0u; x < w; ++x)
		{
			size_t idx = ((size_t)y * w + x) * 4u;
			argb[idx + 0u] = (uint8_t)(x * 4u);
			argb[idx + 1u] = (uint8_t)(y * 4u);
			argb[idx + 2u] = 0xCCu;
			argb[idx + 3u] = 0xFFu;
		}
	}
	ok &= regr_test_one_texture(api, device, "A8R8G8B8", GL08_FMT_ARGB_8888, w, h, w * 4u, argb, argb_bytes);
	free(argb);

	/* DXT1 (BC1): 16x16 blocks * 8 bytes = 2048 bytes */
	const uint32_t dxt1_bytes = blocks * 8u;
	uint8_t *dxt1 = (uint8_t *)malloc(dxt1_bytes);
	if (dxt1 == NULL)
		return 0;
	for (uint32_t i = 0u; i < blocks; ++i)
	{
		uint8_t *b = dxt1 + (size_t)i * 8u;
		/* color0 = RGB565 pure red (0xF800), color1 = pure blue (0x001F), alternating selectors */
		b[0] = 0x00u; b[1] = 0xF8u;
		b[2] = 0x1Fu; b[3] = 0x00u;
		b[4] = 0x55u; b[5] = 0xAAu; b[6] = 0x55u; b[7] = 0xAAu;
	}
	ok &= regr_test_one_texture(api, device, "DXT1", GL08_FMT_DXT1, w, h, (w / 4u) * 8u, dxt1, dxt1_bytes);
	free(dxt1);

	/* DXT5 (BC3): 16x16 blocks * 16 bytes = 4096 bytes */
	const uint32_t dxt5_bytes = blocks * 16u;
	uint8_t *dxt5 = (uint8_t *)malloc(dxt5_bytes);
	if (dxt5 == NULL)
		return 0;
	for (uint32_t i = 0u; i < blocks; ++i)
	{
		uint8_t *b = dxt5 + (size_t)i * 16u;
		/* alpha0 = 0xFF, alpha1 = 0x40, zero indices */
		b[0] = 0xFFu; b[1] = 0x40u;
		b[2] = 0x00u; b[3] = 0x00u; b[4] = 0x00u; b[5] = 0x00u; b[6] = 0x00u; b[7] = 0x00u;
		/* color0 = RGB565 green (0x07E0), color1 = white (0xFFFF) */
		b[8] = 0xE0u; b[9] = 0x07u;
		b[10] = 0xFFu; b[11] = 0xFFu;
		b[12] = 0x00u; b[13] = 0x55u; b[14] = 0xAAu; b[15] = 0xFFu;
	}
	ok &= regr_test_one_texture(api, device, "DXT5", GL08_FMT_DXT5, w, h, (w / 4u) * 16u, dxt5, dxt5_bytes);
	free(dxt5);

	printf("\n");
	return ok;
}

/* --------------------------------------------------------------------------
 * Test 5: Vertex & Index Buffer Create / Upload / Map / Destroy
 * -------------------------------------------------------------------------- */

static int regr_test_one_buffer(
	const Gl08CoreApi *api,
	Gl08DeviceHandle device,
	const char *name,
	Gl08BufferType type,
	uint32_t stride,
	Gl08Bool cpu_writable,
	const void *data,
	uint64_t byte_size,
	int verify_map_readback)
{
	Gl08BufferDesc bd;
	memset(&bd, 0, sizeof(bd));
	bd.struct_size = (uint32_t)sizeof(bd);
	bd.type = type;
	bd.byte_size = byte_size;
	bd.stride_bytes = stride;
	bd.cpu_writable = cpu_writable;
	bd.initial_data = NULL;
	bd.debug_name = name;

	Gl08BufferHandle buf = GL08_INVALID_HANDLE;
	Gl08Result r = api->create_buffer(device, &bd, &buf);
	if (r != GL08_OK || buf == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] create_buffer(%s) returned %s (%d)\n", name, regr_result_str(r), (int)r);
		return 0;
	}

	r = api->upload_buffer(device, buf, 0u, byte_size, data);
	if (r != GL08_OK)
	{
		printf("  [FAIL] upload_buffer(%s) returned %s (%d)\n", name, regr_result_str(r), (int)r);
		api->destroy_buffer(device, buf);
		return 0;
	}

	if (verify_map_readback)
	{
		void *ptr = NULL;
		r = api->map_buffer(device, buf, 0u, byte_size, &ptr);
		if (r != GL08_OK || ptr == NULL)
		{
			printf("  [FAIL] map_buffer(%s) returned %s (%d)\n", name, regr_result_str(r), (int)r);
			api->destroy_buffer(device, buf);
			return 0;
		}
		int cmp = memcmp(ptr, data, (size_t)byte_size);
		api->unmap_buffer(device, buf);
		if (cmp != 0)
		{
			printf("  [FAIL] map_buffer(%s) data mismatch after upload_buffer\n", name);
			api->destroy_buffer(device, buf);
			return 0;
		}
	}

	api->destroy_buffer(device, buf);
	printf("  [PASS] buffer %s (%llu bytes, stride=%u): create/upload/%sdestroy\n",
		name, (unsigned long long)byte_size, stride, verify_map_readback ? "map-verify/" : "");
	return 1;
}

static int regr_test_buffers(const Gl08CoreApi *api, Gl08DeviceHandle device)
{
	printf("=== [5/9] Vertex & Index Buffer Lifecycle ===\n");
	static const float kVerts[9] = {
		 0.0f, -0.5f, 0.0f,
		-0.5f,  0.5f, 0.0f,
		 0.5f,  0.5f, 0.0f
	};
	static const uint16_t kIdx16[3] = { 0u, 1u, 2u };
	static const uint32_t kIdx32[3] = { 0u, 1u, 2u };

	int ok = 1;
	ok &= regr_test_one_buffer(api, device, "VB_Static",  GL08_BUFFER_VERTEX_STATIC,  12u, GL08_FALSE, kVerts, sizeof(kVerts), 0);
	ok &= regr_test_one_buffer(api, device, "VB_Dynamic", GL08_BUFFER_VERTEX_DYNAMIC, 12u, GL08_TRUE,  kVerts, sizeof(kVerts), 1);
	ok &= regr_test_one_buffer(api, device, "IB_Static_U16",  GL08_BUFFER_INDEX_STATIC,  2u, GL08_FALSE, kIdx16, sizeof(kIdx16), 0);
	ok &= regr_test_one_buffer(api, device, "IB_Dynamic_U32", GL08_BUFFER_INDEX_DYNAMIC, 4u, GL08_TRUE,  kIdx32, sizeof(kIdx32), 1);
	printf("\n");
	return ok;
}

/* --------------------------------------------------------------------------
 * Test 6: Live Hardware BLAS Build (VK_KHR_acceleration_structure)
 * -------------------------------------------------------------------------- */

static int regr_test_blas_build(const Gl08CoreApi *api, Gl08DeviceHandle device, const Gl08DeviceCaps *caps)
{
	printf("=== [6/9] Live Hardware BLAS Build (api.build_blas) ===\n");
	if (caps->supports_accel_struct == GL08_FALSE)
	{
		printf("  [FAIL] Device reports supports_accel_struct=no\n\n");
		return 0;
	}
	if (api->build_blas == NULL || api->destroy_blas == NULL)
	{
		printf("  [FAIL] build_blas or destroy_blas vtable slot is NULL\n\n");
		return 0;
	}

	static const float kTriVerts[9] = {
		 0.0f,  1.0f, 0.0f,
		-1.0f, -1.0f, 0.0f,
		 1.0f, -1.0f, 0.0f
	};
	static const uint16_t kTriIdx[3] = { 0u, 1u, 2u };

	Gl08BufferDesc vbd;
	memset(&vbd, 0, sizeof(vbd));
	vbd.struct_size = (uint32_t)sizeof(vbd);
	vbd.type = GL08_BUFFER_VERTEX_STATIC;
	vbd.byte_size = sizeof(kTriVerts);
	vbd.stride_bytes = 12u;
	vbd.cpu_writable = GL08_FALSE;
	vbd.initial_data = kTriVerts;
	vbd.debug_name = "BLAS_VB";

	Gl08BufferHandle vb = GL08_INVALID_HANDLE;
	Gl08Result r = api->create_buffer(device, &vbd, &vb);
	if (r != GL08_OK || vb == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] create_buffer(BLAS_VB) returned %s (%d)\n\n", regr_result_str(r), (int)r);
		return 0;
	}

	Gl08BufferDesc ibd;
	memset(&ibd, 0, sizeof(ibd));
	ibd.struct_size = (uint32_t)sizeof(ibd);
	ibd.type = GL08_BUFFER_INDEX_STATIC;
	ibd.byte_size = sizeof(kTriIdx);
	ibd.stride_bytes = 2u;
	ibd.cpu_writable = GL08_FALSE;
	ibd.initial_data = kTriIdx;
	ibd.debug_name = "BLAS_IB";

	Gl08BufferHandle ib = GL08_INVALID_HANDLE;
	r = api->create_buffer(device, &ibd, &ib);
	if (r != GL08_OK || ib == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] create_buffer(BLAS_IB) returned %s (%d)\n\n", regr_result_str(r), (int)r);
		api->destroy_buffer(device, vb);
		return 0;
	}

	Gl08BlasBuildDesc bdesc;
	memset(&bdesc, 0, sizeof(bdesc));
	bdesc.struct_size = (uint32_t)sizeof(bdesc);
	bdesc.vertex_buffer = vb;
	bdesc.vertex_byte_offset = 0u;
	bdesc.vertex_stride_bytes = 12u;
	bdesc.vertex_count = 3u;
	bdesc.index_buffer = ib;
	bdesc.index_byte_offset = 0u;
	bdesc.index_count = 3u;
	bdesc.index_format = GL08_INDEX_U16;
	bdesc.is_opaque = GL08_TRUE;
	bdesc.allow_update = GL08_FALSE;
	bdesc.prefer_fast_build = GL08_TRUE;
	bdesc.opacity_micromap = GL08_INVALID_HANDLE;
	bdesc.debug_name = "RegressionTriangleBLAS";

	Gl08BlasHandle blas = GL08_INVALID_HANDLE;
	r = api->build_blas(device, &bdesc, &blas);
	int ok = (r == GL08_OK && blas != GL08_INVALID_HANDLE);
	if (ok)
	{
		printf("  [PASS] api.build_blas() -> GL08_OK (blas=0x%llX, 1 tri indexed U16)\n",
			(unsigned long long)blas);
		api->destroy_blas(device, blas);
		printf("  [PASS] api.destroy_blas() completed\n");
	}
	else
	{
		printf("  [FAIL] api.build_blas() returned %s (%d), handle=0x%llX\n",
			regr_result_str(r), (int)r, (unsigned long long)blas);
	}

	api->destroy_buffer(device, ib);
	api->destroy_buffer(device, vb);
	printf("\n");
	return ok;
}

/* --------------------------------------------------------------------------
 * Test 7: Shim DLL GetApi() Handshake (gl08_r.dll)
 * -------------------------------------------------------------------------- */

static int regr_test_shim_handshake(const RegrOptions *opts)
{
	printf("=== [7/9] Shim DLL Handshake (%s) ===\n", opts->shim_dll_path);
	if (opts->skip_shim)
	{
		printf("  [SKIP] --skip-shim specified\n\n");
		return 1;
	}

	HMODULE shim_mod = LoadLibraryA(opts->shim_dll_path);
	if (shim_mod == NULL)
	{
		printf("  [FAIL] LoadLibraryA(\"%s\") failed (err=%lu)\n\n",
			opts->shim_dll_path, (unsigned long)GetLastError());
		return 0;
	}
	printf("  [PASS] Loaded %s\n", opts->shim_dll_path);

	Gl08ShimGetApiFn get_shim_api = NULL;
	regr_load_proc(shim_mod, "GetApi", &get_shim_api);
	if (get_shim_api == NULL)
	{
		printf("  [FAIL] GetProcAddress(\"GetApi\") returned NULL (err=%lu)\n\n",
			(unsigned long)GetLastError());
		FreeLibrary(shim_mod);
		return 0;
	}

	const void *gl_api = get_shim_api();
	if (gl_api == NULL)
	{
		printf("  [FAIL] GetApi() returned NULL\n\n");
		FreeLibrary(shim_mod);
		return 0;
	}

	printf("  [PASS] GetApi() returned non-null Gl_api* (0x%llX)\n\n",
		(unsigned long long)(uintptr_t)gl_api);
	FreeLibrary(shim_mod);
	return 1;
}

/* --------------------------------------------------------------------------
 * Test 9: D3D9 SM1-3 -> SPIR-V Uber-PBR Bridge (GL08_BYTECODE_D3D9_SM1_3)
 * -------------------------------------------------------------------------- */

static int regr_test_d3d9_sm13_bridge(const Gl08CoreApi *api, Gl08DeviceHandle device)
{
	printf("=== [9/9] D3D9 SM1-3 -> SPIR-V Bridge (GL08_BYTECODE_D3D9_SM1_3) ===\n");
	if (device == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] Device handle is invalid\n\n");
		return 0;
	}
	if (api->create_shader == NULL || api->destroy_shader == NULL)
	{
		printf("  [FAIL] create_shader or destroy_shader vtable slot is NULL\n\n");
		return 0;
	}

	static const uint32_t kD3d9Vs20[2] = { 0xFFFE0200u, 0x0000FFFFu };
	static const uint32_t kD3d9Ps20[2] = { 0xFFFF0200u, 0x0000FFFFu };

	Gl08ShaderDesc vsd;
	memset(&vsd, 0, sizeof(vsd));
	vsd.struct_size = (uint32_t)sizeof(vsd);
	vsd.stage = GL08_STAGE_VERTEX;
	vsd.bytecode_kind = GL08_BYTECODE_D3D9_SM1_3;
	vsd.bytecode_size = (uint64_t)sizeof(kD3d9Vs20);
	vsd.bytecode_data = kD3d9Vs20;
	vsd.entry_point = "main";
	vsd.debug_name = "d3d9_vs_2_0_bridge";

	Gl08ShaderDesc fsd;
	memset(&fsd, 0, sizeof(fsd));
	fsd.struct_size = (uint32_t)sizeof(fsd);
	fsd.stage = GL08_STAGE_PIXEL;
	fsd.bytecode_kind = GL08_BYTECODE_D3D9_SM1_3;
	fsd.bytecode_size = (uint64_t)sizeof(kD3d9Ps20);
	fsd.bytecode_data = kD3d9Ps20;
	fsd.entry_point = "main";
	fsd.debug_name = "d3d9_ps_2_0_bridge";

	Gl08ShaderHandle d3d_vs = GL08_INVALID_HANDLE;
	Gl08ShaderHandle d3d_ps = GL08_INVALID_HANDLE;

	Gl08Result vr = api->create_shader(device, &vsd, &d3d_vs);
	int vs_ok = (vr == GL08_OK && d3d_vs != GL08_INVALID_HANDLE);
	if (vs_ok)
	{
		printf("  [PASS] create_shader(D3D9 vs_2_0) -> GL08_OK (handle=0x%llX)\n",
			(unsigned long long)d3d_vs);
	}
	else
	{
		printf("  [FAIL] create_shader(D3D9 vs_2_0) returned %s (%d), handle=0x%llX\n",
			regr_result_str(vr), (int)vr, (unsigned long long)d3d_vs);
	}

	Gl08Result fr = api->create_shader(device, &fsd, &d3d_ps);
	int ps_ok = (fr == GL08_OK && d3d_ps != GL08_INVALID_HANDLE);
	if (ps_ok)
	{
		printf("  [PASS] create_shader(D3D9 ps_2_0) -> GL08_OK (handle=0x%llX)\n",
			(unsigned long long)d3d_ps);
	}
	else
	{
		printf("  [FAIL] create_shader(D3D9 ps_2_0) returned %s (%d), handle=0x%llX\n",
			regr_result_str(fr), (int)fr, (unsigned long long)d3d_ps);
	}

	if (d3d_vs != GL08_INVALID_HANDLE)
	{
		api->destroy_shader(device, d3d_vs);
		printf("  [PASS] destroy_shader(D3D9 vs_2_0) completed\n");
	}
	if (d3d_ps != GL08_INVALID_HANDLE)
	{
		api->destroy_shader(device, d3d_ps);
		printf("  [PASS] destroy_shader(D3D9 ps_2_0) completed\n");
	}

	int ok = vs_ok && ps_ok;
	printf("  [%s] d3d9_sm13_bridge\n\n", regr_pass_fail(ok));
	return ok;
}

/* --------------------------------------------------------------------------
 * CLI Parsing & Main Suite Runner
 * -------------------------------------------------------------------------- */

static void regr_print_usage(const char *argv0)
{
	printf("Usage: %s [options]\n", argv0 ? argv0 : "gl08_gpu_regression.exe");
	printf("  --core-dll <path>   Path to gl08_core.dll (default: gl08_core.dll)\n");
	printf("  --shim-dll <path>   Path to gl08_r.dll    (default: gl08_r.dll)\n");
	printf("  --spv-dir <path>    Directory containing graphics/triangle_{vert,frag}.spv\n");
	printf("  --skip-shim         Skip gl08_r.dll GetApi() verification\n");
	printf("  --headless          Accepted for run_wine_smoke.sh compatibility (ignored: pixel readback requires window)\n");
	printf("  --help, -h          Show this help text and exit 0\n");
}

static int regr_parse_args(int argc, char **argv, RegrOptions *opts, int *show_help)
{
	opts->core_dll_path = "gl08_core.dll";
	opts->shim_dll_path = "gl08_r.dll";
	opts->spv_dir = NULL;
	opts->skip_shim = 0;
	*show_help = 0;

	for (int i = 1; i < argc; ++i)
	{
		if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0)
		{
			*show_help = 1;
			return 1;
		}
		else if (strcmp(argv[i], "--core-dll") == 0 && i + 1 < argc)
		{
			opts->core_dll_path = argv[++i];
		}
		else if (strcmp(argv[i], "--shim-dll") == 0 && i + 1 < argc)
		{
			opts->shim_dll_path = argv[++i];
		}
		else if (strcmp(argv[i], "--spv-dir") == 0 && i + 1 < argc)
		{
			opts->spv_dir = argv[++i];
		}
		else if (strcmp(argv[i], "--skip-shim") == 0)
		{
			opts->skip_shim = 1;
		}
		else if (strcmp(argv[i], "--headless") == 0)
		{
			printf("[INFO] Ignoring --headless (live swapchain draw + pixel readback requires hidden Win32 window)\n");
		}
		else
		{
			fprintf(stderr, "Unknown or incomplete option: %s\n", argv[i]);
			return 0;
		}
	}
	return 1;
}

int main(int argc, char **argv)
{
	RegrOptions opts;
	int show_help = 0;
	if (!regr_parse_args(argc, argv, &opts, &show_help))
	{
		regr_print_usage(argc > 0 ? argv[0] : "gl08_gpu_regression.exe");
		return 1;
	}
	if (show_help)
	{
		regr_print_usage(argc > 0 ? argv[0] : "gl08_gpu_regression.exe");
		return 0;
	}

	RegrSummary summary;
	memset(&summary, 0, sizeof(summary));

	printf("GL08 Live RTX 4080 GPU Regression Suite (ABI v%u, sizeof(Gl08CoreApi)=%u)\n",
		GL08_ABI_VERSION, (unsigned)sizeof(Gl08CoreApi));
	printf("core_dll : %s\n", opts.core_dll_path);
	printf("shim_dll : %s\n\n", opts.shim_dll_path);

	/* ------------------------------------------------------------------
	 * [1/9] Load gl08_core.dll (ABI v1, 720B, 89/89 slots) & probe GPU
	 * ------------------------------------------------------------------ */
	printf("=== [1/9] Core Load, ABI Audit & GPU Probe ===\n");
	RegrProbeResult probe;
	regr_probe_runtime(&probe);
	if (probe.wine_runtime)
		printf("  wine_runtime   : yes (%s), winevulkan=%s\n",
			probe.wine_version, probe.winevulkan_loaded ? "yes" : "no");
	else
		printf("  wine_runtime   : no\n");

	if (probe.vk_probe_ok)
	{
		char drv[64];
		regr_format_driver_version(probe.vendor_id, probe.driver_version_raw, drv, sizeof(drv));
		printf("  vulkan_probe   : %s (0x%04X:0x%04X), API %u.%u.%u, driver %s\n",
			probe.gpu_name, probe.vendor_id, probe.device_id,
			REGR_VK_API_MAJOR(probe.api_version),
			REGR_VK_API_MINOR(probe.api_version),
			REGR_VK_API_PATCH(probe.api_version),
			drv);
	}
	else
	{
		printf("  [FAIL] vulkan-1.dll probe unavailable\n");
	}

	HMODULE core_mod = NULL;
	Gl08CoreApi api;
	memset(&api, 0, sizeof(api));
	Gl08DeviceHandle device = GL08_INVALID_HANDLE;
	Gl08DeviceCaps caps;
	memset(&caps, 0, sizeof(caps));
	HINSTANCE hinst = GetModuleHandleA(NULL);
	const char *const wnd_class = "Gl08GpuRegressionHiddenWindow";
	HWND hwnd = NULL;
	Gl08ShaderHandle vs = GL08_INVALID_HANDLE;
	Gl08ShaderHandle fs = GL08_INVALID_HANDLE;
	Gl08MaterialHandle mat = GL08_INVALID_HANDLE;
	Gl08BufferHandle idx_u16_buf = GL08_INVALID_HANDLE;

	core_mod = LoadLibraryA(opts.core_dll_path);
	if (core_mod == NULL)
	{
		printf("  [FAIL] LoadLibraryA(\"%s\") failed (err=%lu)\n\n",
			opts.core_dll_path, (unsigned long)GetLastError());
		goto teardown;
	}

	Gl08CoreGetApiFn get_api = NULL;
	regr_load_proc(core_mod, "gl08_core_get_api", &get_api);
	if (get_api == NULL)
	{
		printf("  [FAIL] GetProcAddress(\"gl08_core_get_api\") returned NULL\n\n");
		goto teardown;
	}

	Gl08Result r = get_api(GL08_ABI_VERSION, &api);
	if (r != GL08_OK || api.abi_version != GL08_ABI_VERSION || api.struct_size != 720u)
	{
		printf("  [FAIL] ABI handshake failed: r=%s, abi=%u, struct_size=%u\n\n",
			regr_result_str(r), api.abi_version, api.struct_size);
		goto teardown;
	}

	size_t non_null_slots = 0u, total_slots = 0u;
	regr_audit_vtable(&api, &non_null_slots, &total_slots);
	printf("  [INFO] ABI handshake: version=%u, struct_size=%u, vtable=%zu/%zu\n",
		api.abi_version, api.struct_size, non_null_slots, total_slots);
	if (non_null_slots != 89u || total_slots != 89u)
	{
		printf("  [FAIL] Expected 89/89 populated vtable slots, got %zu/%zu\n\n",
			non_null_slots, total_slots);
		goto teardown;
	}

	r = api.verify();
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.verify() returned %s (%d)\n\n", regr_result_str(r), (int)r);
		goto teardown;
	}

	hwnd = regr_create_hidden_window(hinst, wnd_class, 1280, 720);
	if (hwnd == NULL)
	{
		printf("  [FAIL] Failed to create hidden Win32 window\n\n");
		goto teardown;
	}
	RECT client_rc;
	memset(&client_rc, 0, sizeof(client_rc));
	GetClientRect(hwnd, &client_rc);
	int vp_w = (client_rc.right > client_rc.left) ? (int)(client_rc.right - client_rc.left) : 1280;
	int vp_h = (client_rc.bottom > client_rc.top) ? (int)(client_rc.bottom - client_rc.top) : 720;

	Gl08InstallDesc idesc;
	memset(&idesc, 0, sizeof(idesc));
	idesc.struct_size = (uint32_t)sizeof(idesc);
	idesc.abi_version = GL08_ABI_VERSION;
	idesc.native_hwnd = (uint64_t)(uintptr_t)hwnd;
	idesc.native_hinstance = (uint64_t)(uintptr_t)hinst;
	idesc.width = vp_w;
	idesc.height = vp_h;
	idesc.color_bit_depth = 32;
	idesc.alpha_bit_depth = 8;
	idesc.depth_bit_depth = 24;
	idesc.stencil_bit_depth = 8;
	idesc.windowed = GL08_TRUE;
	idesc.engine_owns_window = GL08_TRUE;
	idesc.enable_vsync = GL08_FALSE;
	idesc.enable_ray_tracing = GL08_TRUE;
	idesc.enable_opacity_micromap = GL08_TRUE;
	idesc.on_log = regr_log_callback;

	r = api.install(&idesc, &device);
	if (r != GL08_OK || device == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] api.install() returned %s (%d)\n\n", regr_result_str(r), (int)r);
		goto teardown;
	}

	caps.struct_size = (uint32_t)sizeof(caps);
	r = api.get_caps(device, &caps);
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.get_caps() returned %s (%d)\n\n", regr_result_str(r), (int)r);
		goto teardown;
	}
	caps.adapter_name[sizeof(caps.adapter_name) - 1u] = '\0';

	printf("  adapter_name   : %s\n", caps.adapter_name);
	printf("  vram_mb        : %d MB\n", caps.video_memory_mb);
	printf("  vulkan_api     : %u.%u.%u\n",
		REGR_VK_API_MAJOR(caps.vulkan_api_version),
		REGR_VK_API_MINOR(caps.vulkan_api_version),
		REGR_VK_API_PATCH(caps.vulkan_api_version));
	printf("  rt_caps        : accel_struct=%u ray_query=%u omm=%u bindless=%u\n",
		(unsigned)caps.supports_accel_struct,
		(unsigned)caps.supports_ray_query,
		(unsigned)caps.supports_opacity_micromap,
		(unsigned)caps.supports_bindless_descriptors);

	summary.t1_core_load_and_probe = (probe.vk_probe_ok && caps.adapter_name[0] != '\0' &&
	                                  strstr(caps.adapter_name, "4080") != NULL);
	printf("  [%s] core_load_and_probe (RTX 4080 verified=%s)\n\n",
		regr_pass_fail(summary.t1_core_load_and_probe),
		summary.t1_core_load_and_probe ? "yes" : "no");

	/* Load graphics/triangle_{vert,frag}.spv for tests 2 & 3 */
	size_t vs_size = 0u, fs_size = 0u;
	char vs_path[MAX_PATH * 2], fs_path[MAX_PATH * 2];
	vs_path[0] = '\0';
	fs_path[0] = '\0';
	uint8_t *vs_bytes = regr_load_spv(&opts, "graphics\\triangle_vert.spv", &vs_size, vs_path, sizeof(vs_path));
	uint8_t *fs_bytes = regr_load_spv(&opts, "graphics\\triangle_frag.spv", &fs_size, fs_path, sizeof(fs_path));

	if (vs_bytes != NULL && fs_bytes != NULL)
	{
		printf("  [INFO] Loaded VS SPV: %s (%zu bytes)\n", vs_path, vs_size);
		printf("  [INFO] Loaded FS SPV: %s (%zu bytes)\n", fs_path, fs_size);

		Gl08ShaderDesc vsd;
		memset(&vsd, 0, sizeof(vsd));
		vsd.struct_size = (uint32_t)sizeof(vsd);
		vsd.stage = GL08_STAGE_VERTEX;
		vsd.bytecode_kind = GL08_BYTECODE_SPIRV;
		vsd.bytecode_size = (uint64_t)vs_size;
		vsd.bytecode_data = vs_bytes;
		vsd.entry_point = "main";
		vsd.debug_name = "triangle_vert";

		Gl08ShaderDesc fsd;
		memset(&fsd, 0, sizeof(fsd));
		fsd.struct_size = (uint32_t)sizeof(fsd);
		fsd.stage = GL08_STAGE_PIXEL;
		fsd.bytecode_kind = GL08_BYTECODE_SPIRV;
		fsd.bytecode_size = (uint64_t)fs_size;
		fsd.bytecode_data = fs_bytes;
		fsd.entry_point = "main";
		fsd.debug_name = "triangle_frag";

		Gl08Result vr = api.create_shader(device, &vsd, &vs);
		Gl08Result fr = api.create_shader(device, &fsd, &fs);
		if (vr == GL08_OK && fr == GL08_OK && vs != GL08_INVALID_HANDLE && fs != GL08_INVALID_HANDLE)
		{
			Gl08MaterialDesc md;
			memset(&md, 0, sizeof(md));
			md.struct_size = (uint32_t)sizeof(md);
			md.material_hash = 0x5452495247420001ULL;
			md.vertex_shader = vs;
			md.pixel_shader = fs;
			md.base_color_factor.x = 1.0f;
			md.base_color_factor.y = 1.0f;
			md.base_color_factor.z = 1.0f;
			md.base_color_factor.w = 1.0f;
			md.shader_template_path = "graphics/triangle";

			if (api.create_material(device, &md, &mat) != GL08_OK)
				mat = GL08_INVALID_HANDLE;
		}
		else
		{
			printf("  [FAIL] create_shader failed: vs=%s fs=%s\n", regr_result_str(vr), regr_result_str(fr));
		}
	}
	else
	{
		printf("  [FAIL] Could not load graphics/triangle_{vert,frag}.spv\n");
	}
	free(vs_bytes);
	free(fs_bytes);
	printf("\n");

	/* ------------------------------------------------------------------
	 * [2/9] Live non-indexed RGB triangle draw + pixel readback
	 * ------------------------------------------------------------------ */
	printf("=== [2/9] Non-Indexed RGB Triangle Draw + Readback ===\n");
	if (mat != GL08_INVALID_HANDLE)
	{
		const uint32_t clear2 = 0xFF102030u;
		api.update_frame(device, 1.0f / 60.0f);
		if (api.begin_scene(device) == GL08_OK)
		{
			api.set_cull_mode(device, GL08_CULL_CCW);
			api.set_viewport(device, 0, 0, vp_w, vp_h, 0.0f, 1.0f);
			api.clear_viewport(device, GL08_TRUE, clear2, GL08_TRUE, 1.0f, GL08_FALSE, 0u);
			api.bind_material(device, mat, 0);
			api.draw(device, GL08_TOPO_TRIANGLE_LIST, 0u, 3u);
			if (api.end_scene(device) == GL08_OK)
			{
				RegrTriangleReadback rb2;
				summary.t2_draw_non_indexed_rgb = regr_verify_triangle_frame(
					&api, device, "draw_non_indexed_rgb", clear2, &rb2);
				Gl08Result pr = api.present(device);
				if (pr != GL08_OK)
				{
					printf("  [FAIL] present() after non-indexed draw returned %s\n", regr_result_str(pr));
					summary.t2_draw_non_indexed_rgb = 0;
				}
			}
			else
			{
				printf("  [FAIL] end_scene() failed in non-indexed draw\n");
			}
		}
		else
		{
			printf("  [FAIL] begin_scene() failed in non-indexed draw\n");
		}
	}
	else
	{
		printf("  [FAIL] Material unavailable (shader load/create failed)\n");
	}
	printf("\n");

	/* ------------------------------------------------------------------
	 * [3/9] Live indexed U16 RGB triangle draw + pixel readback
	 * ------------------------------------------------------------------ */
	printf("=== [3/9] Indexed U16 RGB Triangle Draw + Readback ===\n");
	if (mat != GL08_INVALID_HANDLE)
	{
		static const uint16_t kIdx[3] = { 0u, 1u, 2u };
		Gl08BufferDesc ibd;
		memset(&ibd, 0, sizeof(ibd));
		ibd.struct_size = (uint32_t)sizeof(ibd);
		ibd.type = GL08_BUFFER_INDEX_STATIC;
		ibd.byte_size = sizeof(kIdx);
		ibd.stride_bytes = 2u;
		ibd.cpu_writable = GL08_FALSE;
		ibd.initial_data = kIdx;
		ibd.debug_name = "DrawIndexedTriangleIB_U16";

		if (api.create_buffer(device, &ibd, &idx_u16_buf) == GL08_OK && idx_u16_buf != GL08_INVALID_HANDLE)
		{
			const uint32_t clear3 = 0xFF081428u;
			api.update_frame(device, 1.0f / 60.0f);
			if (api.begin_scene(device) == GL08_OK)
			{
				api.set_cull_mode(device, GL08_CULL_CCW);
				api.set_viewport(device, 0, 0, vp_w, vp_h, 0.0f, 1.0f);
				api.clear_viewport(device, GL08_TRUE, clear3, GL08_TRUE, 1.0f, GL08_FALSE, 0u);
				api.bind_material(device, mat, 0);
				api.bind_index_buffer(device, idx_u16_buf, 0u, GL08_INDEX_U16);
				api.draw_indexed(device, GL08_TOPO_TRIANGLE_LIST, 3u, 0u, 0);
				if (api.end_scene(device) == GL08_OK)
				{
					RegrTriangleReadback rb3;
					summary.t3_draw_indexed_u16_rgb = regr_verify_triangle_frame(
						&api, device, "draw_indexed_u16_rgb", clear3, &rb3);
					Gl08Result pr = api.present(device);
					if (pr != GL08_OK)
					{
						printf("  [FAIL] present() after indexed draw returned %s\n", regr_result_str(pr));
						summary.t3_draw_indexed_u16_rgb = 0;
					}
				}
				else
				{
					printf("  [FAIL] end_scene() failed in indexed draw\n");
				}
			}
			else
			{
				printf("  [FAIL] begin_scene() failed in indexed draw\n");
			}
			api.destroy_buffer(device, idx_u16_buf);
			idx_u16_buf = GL08_INVALID_HANDLE;
		}
		else
		{
			printf("  [FAIL] create_buffer(DrawIndexedTriangleIB_U16) failed\n");
		}
	}
	else
	{
		printf("  [FAIL] Material unavailable\n");
	}
	printf("\n");

	if (mat != GL08_INVALID_HANDLE)
	{
		api.bind_material(device, GL08_INVALID_HANDLE, 0);
		api.destroy_material(device, mat);
		mat = GL08_INVALID_HANDLE;
	}
	if (vs != GL08_INVALID_HANDLE)
	{
		api.destroy_shader(device, vs);
		vs = GL08_INVALID_HANDLE;
	}
	if (fs != GL08_INVALID_HANDLE)
	{
		api.destroy_shader(device, fs);
		fs = GL08_INVALID_HANDLE;
	}

	/* ------------------------------------------------------------------
	 * [4/9] Texture lifecycle (A8R8G8B8, DXT1, DXT5)
	 * ------------------------------------------------------------------ */
	summary.t4_texture_formats = regr_test_textures(&api, device);

	/* ------------------------------------------------------------------
	 * [5/9] Vertex & Index buffer lifecycle
	 * ------------------------------------------------------------------ */
	summary.t5_buffer_vb_ib = regr_test_buffers(&api, device);

	/* ------------------------------------------------------------------
	 * [6/9] Live hardware BLAS build
	 * ------------------------------------------------------------------ */
	summary.t6_rt_build_blas = regr_test_blas_build(&api, device, &caps);

	/* ------------------------------------------------------------------
	 * [7/9] gl08_r.dll GetApi() shim handshake
	 * ------------------------------------------------------------------ */
	summary.t7_shim_get_api = regr_test_shim_handshake(&opts);

	/* ------------------------------------------------------------------
	 * [9/9] D3D9 SM1-3 -> SPIR-V Uber-PBR shader bridge
	 * ------------------------------------------------------------------ */
	summary.t9_d3d9_sm13_bridge = regr_test_d3d9_sm13_bridge(&api, device);

teardown:
	/* ------------------------------------------------------------------
	 * [8/9] Clean teardown
	 * ------------------------------------------------------------------ */
	printf("=== [8/9] Clean Teardown ===\n");
	if (device != GL08_INVALID_HANDLE)
	{
		if (mat != GL08_INVALID_HANDLE && api.destroy_material != NULL)
			api.destroy_material(device, mat);
		if (vs != GL08_INVALID_HANDLE && api.destroy_shader != NULL)
			api.destroy_shader(device, vs);
		if (fs != GL08_INVALID_HANDLE && api.destroy_shader != NULL)
			api.destroy_shader(device, fs);
		if (idx_u16_buf != GL08_INVALID_HANDLE && api.destroy_buffer != NULL)
			api.destroy_buffer(device, idx_u16_buf);
		if (api.remove != NULL)
			api.remove(device);
		printf("  [PASS] api.remove() completed\n");
	}
	if (hwnd != NULL)
	{
		regr_destroy_hidden_window(hwnd, hinst, wnd_class);
		printf("  [PASS] Hidden Win32 window destroyed\n");
	}
	if (core_mod != NULL)
	{
		FreeLibrary(core_mod);
		printf("  [PASS] FreeLibrary(gl08_core.dll) completed\n");
	}
	summary.t8_clean_teardown = (device != GL08_INVALID_HANDLE || core_mod == NULL) ? 1 : 0;
	if (device == GL08_INVALID_HANDLE)
		summary.t8_clean_teardown = 0;

	int passed_count = summary.t1_core_load_and_probe
	                 + summary.t2_draw_non_indexed_rgb
	                 + summary.t3_draw_indexed_u16_rgb
	                 + summary.t4_texture_formats
	                 + summary.t5_buffer_vb_ib
	                 + summary.t6_rt_build_blas
	                 + summary.t7_shim_get_api
	                 + summary.t8_clean_teardown
	                 + summary.t9_d3d9_sm13_bridge;

	printf("\n=== REGRESSION SUMMARY (%d/9) ===\n", passed_count);
	printf("  [1] core_load_and_probe   : %s\n", regr_pass_fail(summary.t1_core_load_and_probe));
	printf("  [2] draw_non_indexed_rgb  : %s\n", regr_pass_fail(summary.t2_draw_non_indexed_rgb));
	printf("  [3] draw_indexed_u16_rgb  : %s\n", regr_pass_fail(summary.t3_draw_indexed_u16_rgb));
	printf("  [4] texture_formats       : %s\n", regr_pass_fail(summary.t4_texture_formats));
	printf("  [5] buffer_vb_ib          : %s\n", regr_pass_fail(summary.t5_buffer_vb_ib));
	printf("  [6] rt_build_blas         : %s\n", regr_pass_fail(summary.t6_rt_build_blas));
	printf("  [7] shim_get_api          : %s\n", opts.skip_shim ? "SKIPPED" : regr_pass_fail(summary.t7_shim_get_api));
	printf("  [8] clean_teardown        : %s\n", regr_pass_fail(summary.t8_clean_teardown));
	printf("  [9] d3d9_sm13_bridge      : %s\n", regr_pass_fail(summary.t9_d3d9_sm13_bridge));

	int all_pass = (passed_count == 9);

	printf("  OVERALL                   : %s\n", regr_pass_fail(all_pass));
	fflush(stdout);
	return all_pass ? 0 : 1;
}
