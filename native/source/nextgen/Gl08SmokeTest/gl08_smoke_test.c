/* ==========================================================================
 *
 * gl08_smoke_test.c
 *
 * Standalone pure-C11 Windows / Proton / Wine smoke test harness for Wave 4:
 *   gl08_r.dll -> gl08_core.dll -> vulkan-1.dll / winevulkan.dll -> RTX 4080
 *
 * Strict constraints:
 *   - Pure C11, ZERO Vulkan headers, ZERO C++ / STL
 *   - Links only KERNEL32 + USER32 (+ standard C runtime)
 *   - Includes only ../Gl08Abi/gl08_c_abi.h (ABI firewall v1)
 *
 * Exit code:
 *   - 0 ONLY on full pass (or --help)
 *   - 1 on any failure (missing DLL, ABI mismatch, init/frame error, bad args)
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
 * Compile-time sanity checks on Gl08CoreApi (x86-64 ABI v1)
 * -------------------------------------------------------------------------- */

GL08_STATIC_ASSERT(GL08_ABI_VERSION == 1u, gl08_abi_version_must_be_1);
GL08_STATIC_ASSERT(sizeof(Gl08Bool) == 4u, gl08_bool_must_be_u32);
GL08_STATIC_ASSERT(sizeof(void *) == 8u, expected_win64_pe32_plus);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, struct_size) == 0u, core_api_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, abi_version) == 4u, core_api_abi_version_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, verify) == 8u, core_api_verify_off);

/* --------------------------------------------------------------------------
 * Minimal header-free Vulkan 1.x ABI types for dynamic runtime probe ONLY
 * (loaded dynamically via LoadLibraryA("vulkan-1.dll") + vkGetInstanceProcAddr;
 *  zero Vulkan headers, zero link-time Vulkan import library).
 * -------------------------------------------------------------------------- */

typedef int32_t  SmokeVkResult;
typedef uint32_t SmokeVkFlags;
typedef uint64_t SmokeVkInstance;
typedef uint64_t SmokeVkPhysicalDevice;

#define SMOKE_VK_SUCCESS                    0
#define SMOKE_VK_STRUCTURE_TYPE_APP_INFO    0u
#define SMOKE_VK_STRUCTURE_TYPE_INST_INFO   1u
#define SMOKE_VK_PHYS_DEV_TYPE_DISCRETE_GPU 2u
#define SMOKE_VK_PHYS_DEV_TYPE_INTEGRATED   1u
#define SMOKE_VK_MAKE_API_VERSION(maj, min, pat) \
	(((uint32_t)(maj) << 22) | ((uint32_t)(min) << 12) | (uint32_t)(pat))
#define SMOKE_VK_API_MAJOR(v) (((uint32_t)(v) >> 22) & 0x7Fu)
#define SMOKE_VK_API_MINOR(v) (((uint32_t)(v) >> 12) & 0x3FFu)
#define SMOKE_VK_API_PATCH(v) ((uint32_t)(v) & 0xFFFu)

typedef struct SmokeVkApplicationInfo
{
	uint32_t    sType;
	const void *pNext;
	const char *pApplicationName;
	uint32_t    applicationVersion;
	const char *pEngineName;
	uint32_t    engineVersion;
	uint32_t    apiVersion;
} SmokeVkApplicationInfo;

typedef struct SmokeVkInstanceCreateInfo
{
	uint32_t                      sType;
	const void                   *pNext;
	SmokeVkFlags                  flags;
	const SmokeVkApplicationInfo *pApplicationInfo;
	uint32_t                      enabledLayerCount;
	const char *const            *ppEnabledLayerNames;
	uint32_t                      enabledExtensionCount;
	const char *const            *ppEnabledExtensionNames;
} SmokeVkInstanceCreateInfo;

typedef struct SmokeVkExtensionProperties
{
	char     extensionName[256];
	uint32_t specVersion;
} SmokeVkExtensionProperties;

/* First 292 bytes are ABI-frozen across all Vulkan 1.x versions; generous tail
 * absorbs VkPhysicalDeviceLimits (504B) + SparseProperties (20B) + padding. */
typedef struct SmokeVkPhysicalDeviceProperties
{
	uint32_t apiVersion;
	uint32_t driverVersion;
	uint32_t vendorID;
	uint32_t deviceID;
	uint32_t deviceType;
	char     deviceName[256];
	uint8_t  pipelineCacheUUID[16];
	uint8_t  limits_and_sparse_pad[2048];
} SmokeVkPhysicalDeviceProperties;

GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, apiVersion) == 0u, vk_prop_api);
GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, driverVersion) == 4u, vk_prop_drv);
GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, vendorID) == 8u, vk_prop_vid);
GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, deviceID) == 12u, vk_prop_did);
GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, deviceType) == 16u, vk_prop_type);
GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, deviceName) == 20u, vk_prop_name);
GL08_STATIC_ASSERT(offsetof(SmokeVkPhysicalDeviceProperties, pipelineCacheUUID) == 276u, vk_prop_uuid);
GL08_STATIC_ASSERT(sizeof(SmokeVkExtensionProperties) == 260u, vk_ext_props_size);

typedef void (WINAPI *SmokePfnVoid)(void);
typedef SmokePfnVoid (WINAPI *SmokePfnGetInstanceProcAddr)(SmokeVkInstance instance, const char *pName);
typedef SmokeVkResult (WINAPI *SmokePfnCreateInstance)(const SmokeVkInstanceCreateInfo *pCreateInfo, const void *pAllocator, SmokeVkInstance *pInstance);
typedef void (WINAPI *SmokePfnDestroyInstance)(SmokeVkInstance instance, const void *pAllocator);
typedef SmokeVkResult (WINAPI *SmokePfnEnumeratePhysicalDevices)(SmokeVkInstance instance, uint32_t *pPhysicalDeviceCount, SmokeVkPhysicalDevice *pPhysicalDevices);
typedef void (WINAPI *SmokePfnGetPhysicalDeviceProperties)(SmokeVkPhysicalDevice physicalDevice, SmokeVkPhysicalDeviceProperties *pProperties);
typedef SmokeVkResult (WINAPI *SmokePfnEnumerateDeviceExtensionProperties)(SmokeVkPhysicalDevice physicalDevice, const char *pLayerName, uint32_t *pPropertyCount, SmokeVkExtensionProperties *pProperties);

typedef const char *(GL08_CALL *WineGetVersionFn)(void);
typedef const void *(GL08_CALL *Gl08ShimGetApiFn)(void);

/* --------------------------------------------------------------------------
 * Helper Structs
 * -------------------------------------------------------------------------- */

typedef struct SmokeOptions
{
	const char *core_dll_path;
	const char *shim_dll_path;
	int         headless;
	int         skip_shim;
} SmokeOptions;

typedef struct SmokeExtEntry
{
	const char *short_name;
	const char *vk_ext_name;
	uint32_t    core_major; /* 0 if never promoted to core */
	uint32_t    core_minor;
	int         ext_present;
	int         core_promoted;
} SmokeExtEntry;

typedef struct SmokeProbeResult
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
	SmokeExtEntry exts[9];
} SmokeProbeResult;

/* --------------------------------------------------------------------------
 * Utilities
 * -------------------------------------------------------------------------- */

static void smoke_log_callback(int32_t level, const char *message, void *user_data)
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

static LRESULT CALLBACK smoke_wndproc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp)
{
	return DefWindowProcA(hwnd, msg, wp, lp);
}

static const char *smoke_result_str(Gl08Result r)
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

static const char *smoke_bool_str(Gl08Bool b)
{
	return (b != GL08_FALSE) ? "yes" : "no";
}

static const char *smoke_device_type_str(uint32_t dt)
{
	switch (dt)
	{
		case 1u: return "INTEGRATED_GPU";
		case 2u: return "DISCRETE_GPU";
		case 3u: return "VIRTUAL_GPU";
		case 4u: return "CPU";
		default: return "OTHER";
	}
}

static void smoke_format_driver_version(uint32_t vendor_id, uint32_t raw, char *buf, size_t buf_sz)
{
	if (vendor_id == 0x10DEu)
	{
		uint32_t maj = (raw >> 22) & 0x3FFu;
		uint32_t min = (raw >> 14) & 0xFFu;
		uint32_t sec = (raw >> 6)  & 0xFFu;
		uint32_t ter =  raw        & 0x3Fu;
		snprintf(buf, buf_sz, "%u.%u.%u.%u (raw=0x%08X)", maj, min, sec, ter, raw);
	}
	else
	{
		snprintf(buf, buf_sz, "%u.%u.%u (raw=0x%08X)",
			SMOKE_VK_API_MAJOR(raw),
			SMOKE_VK_API_MINOR(raw),
			SMOKE_VK_API_PATCH(raw),
			raw);
	}
}

static void smoke_load_proc(HMODULE mod, const char *name, void *out_fn_ptr)
{
	FARPROC p = GetProcAddress(mod, name);
	memcpy(out_fn_ptr, &p, sizeof(p));
}

static void smoke_load_vk_proc(SmokePfnGetInstanceProcAddr gipa, SmokeVkInstance inst, const char *name, void *out_fn_ptr)
{
	SmokePfnVoid p = gipa(inst, name);
	memcpy(out_fn_ptr, &p, sizeof(p));
}

static void smoke_init_ext_table(SmokeExtEntry exts[9])
{
	static const SmokeExtEntry kInit[9] = {
		{ "dynamic_rendering",      "VK_KHR_dynamic_rendering",      1u, 3u, 0, 0 },
		{ "synchronization2",       "VK_KHR_synchronization2",       1u, 3u, 0, 0 },
		{ "descriptor_indexing",    "VK_EXT_descriptor_indexing",    1u, 2u, 0, 0 },
		{ "buffer_device_address",  "VK_KHR_buffer_device_address",  1u, 2u, 0, 0 },
		{ "acceleration_structure", "VK_KHR_acceleration_structure", 0u, 0u, 0, 0 },
		{ "ray_query",              "VK_KHR_ray_query",              0u, 0u, 0, 0 },
		{ "opacity_micromap",       "VK_EXT_opacity_micromap",       0u, 0u, 0, 0 },
		{ "fragment_shading_rate",  "VK_KHR_fragment_shading_rate",  0u, 0u, 0, 0 },
		{ "nvx_binary_import",      "VK_NVX_binary_import",          0u, 0u, 0, 0 }
	};
	memcpy(exts, kInit, sizeof(kInit));
}

/* --------------------------------------------------------------------------
 * Runtime Wine / winevulkan / Header-free Vulkan 1.3 Probe
 * -------------------------------------------------------------------------- */

static void smoke_probe_vulkan_and_wine(SmokeProbeResult *res)
{
	memset(res, 0, sizeof(*res));
	smoke_init_ext_table(res->exts);

	/* 1. Detect Wine/Proton via ntdll!wine_get_version */
	HMODULE ntdll = GetModuleHandleA("ntdll.dll");
	if (ntdll != NULL)
	{
		WineGetVersionFn wine_get_version = NULL;
		smoke_load_proc(ntdll, "wine_get_version", &wine_get_version);
		if (wine_get_version != NULL)
		{
			const char *ver = wine_get_version();
			res->wine_runtime = 1;
			snprintf(res->wine_version, sizeof(res->wine_version), "%s", ver ? ver : "unknown");
		}
	}

	/* 2. Check if winevulkan.dll is already mapped */
	if (GetModuleHandleA("winevulkan.dll") != NULL)
		res->winevulkan_loaded = 1;

	/* 3. Dynamically load vulkan-1.dll for GPU + extension probe */
	HMODULE vk_mod = LoadLibraryA("vulkan-1.dll");
	if (vk_mod == NULL)
	{
		printf("[PROBE] vulkan-1.dll load FAILED (GetLastError=%lu)\n", (unsigned long)GetLastError());
		return;
	}

	/* Loading vulkan-1.dll under Proton/Wine typically pulls in winevulkan.dll */
	if (GetModuleHandleA("winevulkan.dll") != NULL)
		res->winevulkan_loaded = 1;

	SmokePfnGetInstanceProcAddr gipa = NULL;
	smoke_load_proc(vk_mod, "vkGetInstanceProcAddr", &gipa);
	if (gipa == NULL)
	{
		printf("[PROBE] vkGetInstanceProcAddr missing in vulkan-1.dll\n");
		FreeLibrary(vk_mod);
		return;
	}

	SmokePfnCreateInstance create_instance = NULL;
	smoke_load_vk_proc(gipa, 0u, "vkCreateInstance", &create_instance);
	if (create_instance == NULL)
	{
		printf("[PROBE] vkCreateInstance unavailable\n");
		FreeLibrary(vk_mod);
		return;
	}

	SmokeVkApplicationInfo app;
	memset(&app, 0, sizeof(app));
	app.sType = SMOKE_VK_STRUCTURE_TYPE_APP_INFO;
	app.pApplicationName = "Gl08SmokeTest";
	app.applicationVersion = 1u;
	app.pEngineName = "SWG-NextGen-Smoke";
	app.engineVersion = 1u;
	app.apiVersion = SMOKE_VK_MAKE_API_VERSION(1u, 3u, 0u);

	SmokeVkInstanceCreateInfo ici;
	memset(&ici, 0, sizeof(ici));
	ici.sType = SMOKE_VK_STRUCTURE_TYPE_INST_INFO;
	ici.pApplicationInfo = &app;

	SmokeVkInstance inst = 0u;
	SmokeVkResult vr = create_instance(&ici, NULL, &inst);
	if (vr != SMOKE_VK_SUCCESS || inst == 0u)
	{
		/* Fallback to 1.0 instance creation if loader rejects 1.3 */
		app.apiVersion = SMOKE_VK_MAKE_API_VERSION(1u, 0u, 0u);
		vr = create_instance(&ici, NULL, &inst);
	}
	if (vr != SMOKE_VK_SUCCESS || inst == 0u)
	{
		printf("[PROBE] vkCreateInstance failed (VkResult=%d)\n", (int)vr);
		FreeLibrary(vk_mod);
		return;
	}

	SmokePfnDestroyInstance destroy_instance = NULL;
	SmokePfnEnumeratePhysicalDevices enum_devs = NULL;
	SmokePfnGetPhysicalDeviceProperties get_props = NULL;
	SmokePfnEnumerateDeviceExtensionProperties enum_exts = NULL;
	smoke_load_vk_proc(gipa, inst, "vkDestroyInstance", &destroy_instance);
	smoke_load_vk_proc(gipa, inst, "vkEnumeratePhysicalDevices", &enum_devs);
	smoke_load_vk_proc(gipa, inst, "vkGetPhysicalDeviceProperties", &get_props);
	smoke_load_vk_proc(gipa, inst, "vkEnumerateDeviceExtensionProperties", &enum_exts);

	if (enum_devs == NULL || get_props == NULL || enum_exts == NULL)
	{
		printf("[PROBE] Required Vulkan instance entrypoints missing\n");
		if (destroy_instance != NULL)
			destroy_instance(inst, NULL);
		FreeLibrary(vk_mod);
		return;
	}

	uint32_t dev_count = 0u;
	vr = enum_devs(inst, &dev_count, NULL);
	if (vr == SMOKE_VK_SUCCESS && dev_count > 0u)
	{
		SmokeVkPhysicalDevice *devs = (SmokeVkPhysicalDevice *)calloc(dev_count, sizeof(*devs));
		if (devs != NULL && enum_devs(inst, &dev_count, devs) == SMOKE_VK_SUCCESS)
		{
			uint32_t best_idx = 0u;
			int64_t best_score = -1;
			SmokeVkPhysicalDeviceProperties best_props;
			memset(&best_props, 0, sizeof(best_props));

			for (uint32_t i = 0u; i < dev_count; ++i)
			{
				SmokeVkPhysicalDeviceProperties props;
				memset(&props, 0, sizeof(props));
				get_props(devs[i], &props);

				int64_t score = 0;
				if (props.deviceType == SMOKE_VK_PHYS_DEV_TYPE_DISCRETE_GPU)
					score += 10000;
				else if (props.deviceType == SMOKE_VK_PHYS_DEV_TYPE_INTEGRATED)
					score += 1000;
				if (props.vendorID == 0x10DEu)
					score += 500;
				if (props.apiVersion >= SMOKE_VK_MAKE_API_VERSION(1u, 3u, 0u))
					score += 200;

				if (score > best_score)
				{
					best_score = score;
					best_idx = i;
					best_props = props;
				}
			}

			res->vk_probe_ok = 1;
			best_props.deviceName[sizeof(best_props.deviceName) - 1u] = '\0';
			snprintf(res->gpu_name, sizeof(res->gpu_name), "%s", best_props.deviceName);
			res->vendor_id = best_props.vendorID;
			res->device_id = best_props.deviceID;
			res->device_type = best_props.deviceType;
			res->api_version = best_props.apiVersion;
			res->driver_version_raw = best_props.driverVersion;

			uint32_t api_maj = SMOKE_VK_API_MAJOR(best_props.apiVersion);
			uint32_t api_min = SMOKE_VK_API_MINOR(best_props.apiVersion);
			for (size_t k = 0; k < 9u; ++k)
			{
				if (res->exts[k].core_major > 0u)
				{
					if (api_maj > res->exts[k].core_major ||
					    (api_maj == res->exts[k].core_major && api_min >= res->exts[k].core_minor))
					{
						res->exts[k].core_promoted = 1;
					}
				}
			}

			uint32_t ext_count = 0u;
			if (enum_exts(devs[best_idx], NULL, &ext_count, NULL) == SMOKE_VK_SUCCESS && ext_count > 0u)
			{
				SmokeVkExtensionProperties *ext_list =
					(SmokeVkExtensionProperties *)calloc(ext_count, sizeof(*ext_list));
				if (ext_list != NULL &&
				    enum_exts(devs[best_idx], NULL, &ext_count, ext_list) == SMOKE_VK_SUCCESS)
				{
					for (uint32_t e = 0u; e < ext_count; ++e)
					{
						ext_list[e].extensionName[255] = '\0';
						for (size_t k = 0; k < 9u; ++k)
						{
							if (strcmp(ext_list[e].extensionName, res->exts[k].vk_ext_name) == 0)
								res->exts[k].ext_present = 1;
						}
					}
				}
				free(ext_list);
			}
		}
		free(devs);
	}

	if (GetModuleHandleA("winevulkan.dll") != NULL)
		res->winevulkan_loaded = 1;

	if (destroy_instance != NULL)
		destroy_instance(inst, NULL);
	FreeLibrary(vk_mod);
}

static void smoke_print_probe(const SmokeProbeResult *res)
{
	printf("=== Runtime / Hardware Vulkan Probe (header-free) ===\n");
	if (res->wine_runtime)
		printf("  wine_runtime      : yes (wine %s)\n", res->wine_version);
	else
		printf("  wine_runtime      : no\n");
	printf("  winevulkan.dll    : %s\n", res->winevulkan_loaded ? "DETECTED" : "not detected");

	if (!res->vk_probe_ok)
	{
		printf("  vulkan_probe      : UNAVAILABLE\n");
		return;
	}

	char drv_buf[64];
	smoke_format_driver_version(res->vendor_id, res->driver_version_raw, drv_buf, sizeof(drv_buf));

	printf("  gpu_name          : %s\n", res->gpu_name);
	printf("  pci_id            : 0x%04X:0x%04X (%s)\n",
		res->vendor_id, res->device_id, smoke_device_type_str(res->device_type));
	printf("  vulkan_api        : %u.%u.%u\n",
		SMOKE_VK_API_MAJOR(res->api_version),
		SMOKE_VK_API_MINOR(res->api_version),
		SMOKE_VK_API_PATCH(res->api_version));
	printf("  driver_version    : %s\n", drv_buf);
	printf("  target_extensions (9/9 checked):\n");
	for (size_t k = 0; k < 9u; ++k)
	{
		const SmokeExtEntry *e = &res->exts[k];
		int supported = (e->ext_present || e->core_promoted);
		printf("    [%-7s] %-24s (%s)%s\n",
			supported ? "SUPPORT" : "MISSING",
			e->short_name,
			e->vk_ext_name,
			(e->core_promoted && !e->ext_present) ? " [core]" :
			(e->core_promoted && e->ext_present)  ? " [ext+core]" : "");
	}
	printf("\n");
	fflush(stdout);
}

/* --------------------------------------------------------------------------
 * Hidden Win32 Window Helper (for surface lifecycle test)
 * -------------------------------------------------------------------------- */

static HWND smoke_create_hidden_window(HINSTANCE hinst, const char *class_name, int w, int h)
{
	WNDCLASSEXA wc;
	memset(&wc, 0, sizeof(wc));
	wc.cbSize = (UINT)sizeof(wc);
	wc.style = CS_OWNDC;
	wc.lpfnWndProc = smoke_wndproc;
	wc.hInstance = hinst;
	wc.lpszClassName = class_name;

	if (!RegisterClassExA(&wc))
	{
		DWORD err = GetLastError();
		if (err != ERROR_CLASS_ALREADY_EXISTS)
		{
			printf("  [FAIL] RegisterClassExA failed (err=%lu)\n", (unsigned long)err);
			return NULL;
		}
	}

	HWND hwnd = CreateWindowExA(
		0u,
		class_name,
		"GL08 Smoke Test (Hidden)",
		WS_OVERLAPPEDWINDOW,
		CW_USEDEFAULT, CW_USEDEFAULT,
		w, h,
		NULL, NULL, hinst, NULL);
	if (hwnd == NULL)
	{
		printf("  [FAIL] CreateWindowExA failed (err=%lu)\n", (unsigned long)GetLastError());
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

static void smoke_destroy_hidden_window(HWND hwnd, HINSTANCE hinst, const char *class_name)
{
	if (hwnd != NULL)
		DestroyWindow(hwnd);
	UnregisterClassA(class_name, hinst);
}

/* --------------------------------------------------------------------------
 * Vtable Audit Helper
 * -------------------------------------------------------------------------- */

static void smoke_audit_vtable(const Gl08CoreApi *api, size_t *out_non_null, size_t *out_total)
{
	const size_t ptr_offset = offsetof(Gl08CoreApi, verify);
	const size_t total = (sizeof(Gl08CoreApi) - ptr_offset) / sizeof(void *);
	size_t non_null = 0u;
	const uint8_t *base = (const uint8_t *)api + ptr_offset;
	for (size_t i = 0; i < total; ++i)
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
 * Core DLL Test (gl08_core.dll)
 * -------------------------------------------------------------------------- */

static int smoke_test_core_dll(const SmokeOptions *opts, const SmokeProbeResult *probe)
{
	int ok = 1;
	HMODULE core_mod = NULL;
	Gl08CoreApi api;
	Gl08DeviceHandle device = GL08_INVALID_HANDLE;
	HWND hwnd = NULL;
	HINSTANCE hinst = GetModuleHandleA(NULL);
	const char *const wnd_class = "Gl08SmokeTestHiddenWindow";

	memset(&api, 0, sizeof(api));

	printf("=== Core Backend Test: %s ===\n", opts->core_dll_path);

	core_mod = LoadLibraryA(opts->core_dll_path);
	if (core_mod == NULL)
	{
		printf("  [FAIL] LoadLibraryA(\"%s\") failed (GetLastError=%lu)\n",
			opts->core_dll_path, (unsigned long)GetLastError());
		return 0;
	}
	printf("  [PASS] Loaded %s\n", opts->core_dll_path);

	Gl08CoreGetApiFn get_api = NULL;
	smoke_load_proc(core_mod, "gl08_core_get_api", &get_api);
	if (get_api == NULL)
	{
		printf("  [FAIL] GetProcAddress(\"gl08_core_get_api\") returned NULL (err=%lu)\n",
			(unsigned long)GetLastError());
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] Resolved gl08_core_get_api\n");

	Gl08Result r = get_api(GL08_ABI_VERSION, &api);
	if (r != GL08_OK)
	{
		printf("  [FAIL] gl08_core_get_api(%u) returned %s (%d)\n",
			GL08_ABI_VERSION, smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}

	if (api.abi_version != GL08_ABI_VERSION)
	{
		printf("  [FAIL] ABI version mismatch: expected %u, got %u\n",
			GL08_ABI_VERSION, api.abi_version);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] ABI version handshake: %u (expected %u)\n",
		api.abi_version, GL08_ABI_VERSION);

	const uint32_t expected_size = (uint32_t)sizeof(Gl08CoreApi);
	if (api.struct_size != expected_size)
	{
		printf("  [FAIL] Gl08CoreApi struct_size mismatch: expected %u, got %u\n",
			expected_size, api.struct_size);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] Gl08CoreApi struct_size exact match: %u bytes\n", api.struct_size);

	size_t non_null_fns = 0u, total_fns = 0u;
	smoke_audit_vtable(&api, &non_null_fns, &total_fns);
	printf("  [INFO] Vtable populated: %zu / %zu slots\n", non_null_fns, total_fns);

	if (api.verify == NULL || api.install == NULL || api.remove == NULL ||
	    api.get_caps == NULL || api.resize == NULL ||
	    api.begin_scene == NULL || api.end_scene == NULL || api.present == NULL)
	{
		printf("  [FAIL] Missing one or more required lifecycle function pointers in Gl08CoreApi\n");
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] Required lifecycle vtable slots non-null\n");

	r = api.verify();
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.verify() returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] api.verify() -> GL08_OK\n");

	if (!opts->headless)
	{
		hwnd = smoke_create_hidden_window(hinst, wnd_class, 1280, 720);
		if (hwnd == NULL)
		{
			ok = 0;
			goto cleanup;
		}
		printf("  [PASS] Created hidden Win32 window (1280x720, hwnd=0x%llX)\n",
			(unsigned long long)(uintptr_t)hwnd);
	}
	else
	{
		printf("  [INFO] Headless mode: skipping Win32 window creation (native_hwnd=0)\n");
	}

	Gl08InstallDesc desc;
	memset(&desc, 0, sizeof(desc));
	desc.struct_size = (uint32_t)sizeof(desc);
	desc.abi_version = GL08_ABI_VERSION;
	desc.native_hwnd = (uint64_t)(uintptr_t)hwnd;
	desc.native_hinstance = (uint64_t)(uintptr_t)hinst;
	desc.width = 1280;
	desc.height = 720;
	desc.color_bit_depth = 32;
	desc.alpha_bit_depth = 8;
	desc.depth_bit_depth = 24;
	desc.stencil_bit_depth = 8;
	desc.windowed = GL08_TRUE;
	desc.borderless_window = GL08_FALSE;
	desc.engine_owns_window = (hwnd != NULL) ? GL08_TRUE : GL08_FALSE;
	desc.skip_initial_clear = GL08_FALSE;
	desc.enable_vsync = GL08_FALSE;
	desc.enable_hdr_swapchain = GL08_FALSE;
	desc.enable_validation = GL08_FALSE;
	desc.enable_ray_tracing = GL08_TRUE;
	desc.enable_opacity_micromap = GL08_TRUE;
	desc.enable_nrd = GL08_FALSE;
	desc.enable_reflex = GL08_FALSE;
	desc.on_log = smoke_log_callback;
	desc.on_log_user_data = NULL;

	r = api.install(&desc, &device);
	if (r != GL08_OK || device == GL08_INVALID_HANDLE)
	{
		printf("  [FAIL] api.install() returned %s (%d), handle=0x%llX\n",
			smoke_result_str(r), (int)r, (unsigned long long)device);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] api.install() succeeded (device=0x%llX)\n", (unsigned long long)device);

	Gl08DeviceCaps caps;
	memset(&caps, 0, sizeof(caps));
	caps.struct_size = (uint32_t)sizeof(caps);
	r = api.get_caps(device, &caps);
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.get_caps() returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}
	if (caps.struct_size != (uint32_t)sizeof(caps))
	{
		printf("  [FAIL] Gl08DeviceCaps struct_size mismatch: expected %u, got %u\n",
			(uint32_t)sizeof(caps), caps.struct_size);
		ok = 0;
		goto cleanup;
	}
	caps.adapter_name[sizeof(caps.adapter_name) - 1u] = '\0';

	printf("  --- Gl08DeviceCaps (ABI v1) ---\n");
	printf("    adapter_name              : %s\n", caps.adapter_name);
	printf("    vulkan_api_version        : %u.%u.%u\n",
		SMOKE_VK_API_MAJOR(caps.vulkan_api_version),
		SMOKE_VK_API_MINOR(caps.vulkan_api_version),
		SMOKE_VK_API_PATCH(caps.vulkan_api_version));
	printf("    video_memory_mb           : %d MB\n", caps.video_memory_mb);
	printf("    shader_capability         : %d\n", caps.shader_capability);
	printf("    max_vertex_streams        : %d\n", caps.max_vertex_streams);
	printf("    running_under_wine_proton : %s\n", smoke_bool_str(caps.running_under_wine_proton));
	printf("    supports_bindless_desc    : %s (descriptor_indexing)\n", smoke_bool_str(caps.supports_bindless_descriptors));
	printf("    supports_accel_struct     : %s (acceleration_structure)\n", smoke_bool_str(caps.supports_accel_struct));
	printf("    supports_ray_query        : %s (ray_query)\n", smoke_bool_str(caps.supports_ray_query));
	printf("    supports_opacity_micromap : %s (opacity_micromap)\n", smoke_bool_str(caps.supports_opacity_micromap));
	printf("    supports_mesh_shaders     : %s\n", smoke_bool_str(caps.supports_mesh_shaders));
	printf("    supports_dlss / rr / fg   : %s / %s / %s\n",
		smoke_bool_str(caps.supports_dlss),
		smoke_bool_str(caps.supports_dlss_rr),
		smoke_bool_str(caps.supports_dlss_fg));
	printf("    supports_fsr3 / xess      : %s / %s\n",
		smoke_bool_str(caps.supports_fsr3),
		smoke_bool_str(caps.supports_xess));
	printf("    supports_reflex           : %s\n", smoke_bool_str(caps.supports_reflex));
	printf("    note_abi_v1_caps_gap      : PCI ID, driver_version, dynamic_rendering, synchronization2,\n"
	       "                                buffer_device_address, fragment_shading_rate, and nvx_binary_import\n"
	       "                                are reported by the header-free Vulkan probe above (not yet in Gl08DeviceCaps v1).\n");
	if (probe->winevulkan_loaded && caps.running_under_wine_proton == GL08_FALSE)
		printf("  [WARN] Runtime detected winevulkan.dll, but caps.running_under_wine_proton == no\n");

	/* Exercise resize -> frame begin/end -> present -> shutdown */
	r = api.resize(device, 1600, 900);
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.resize(1600, 900) returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] api.resize(1600, 900) -> GL08_OK\n");

	r = api.resize(device, 1280, 720);
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.resize(1280, 720) returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] api.resize(1280, 720) -> GL08_OK\n");

	if (api.update_frame != NULL)
		api.update_frame(device, 1.0f / 60.0f);

	r = api.begin_scene(device);
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.begin_scene() returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] api.begin_scene() -> GL08_OK\n");

	if (api.set_viewport != NULL)
		api.set_viewport(device, 0, 0, 1280, 720, 0.0f, 1.0f);
	if (api.clear_viewport != NULL)
		api.clear_viewport(device, GL08_TRUE, 0xFF102030u, GL08_TRUE, 1.0f, GL08_FALSE, 0u);

	r = api.end_scene(device);
	if (r != GL08_OK)
	{
		printf("  [FAIL] api.end_scene() returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}
	printf("  [PASS] api.end_scene() -> GL08_OK\n");

	r = api.present(device);
	if (r == GL08_OK)
	{
		printf("  [PASS] api.present() -> GL08_OK\n");
	}
	else if (opts->headless && r == GL08_ERR_UNSUPPORTED)
	{
		printf("  [PASS] api.present() -> GL08_ERR_UNSUPPORTED (expected in headless mode)\n");
	}
	else
	{
		printf("  [FAIL] api.present() returned %s (%d)\n", smoke_result_str(r), (int)r);
		ok = 0;
		goto cleanup;
	}

cleanup:
	if (device != GL08_INVALID_HANDLE && api.remove != NULL)
	{
		api.remove(device);
		printf("  [PASS] api.remove() completed (clean shutdown)\n");
	}
	if (hwnd != NULL)
		smoke_destroy_hidden_window(hwnd, hinst, wnd_class);
	if (core_mod != NULL)
		FreeLibrary(core_mod);
	printf("\n");
	fflush(stdout);
	return ok;
}

/* --------------------------------------------------------------------------
 * Shim DLL Test (gl08_r.dll -> GetApi() != NULL)
 * -------------------------------------------------------------------------- */

static int smoke_test_shim_dll(const SmokeOptions *opts)
{
	if (opts->skip_shim)
	{
		printf("=== Shim Test: SKIPPED (--skip-shim) ===\n\n");
		return 1;
	}

	printf("=== Shim Test: %s ===\n", opts->shim_dll_path);

	HMODULE shim_mod = LoadLibraryA(opts->shim_dll_path);
	if (shim_mod == NULL)
	{
		printf("  [FAIL] LoadLibraryA(\"%s\") failed (GetLastError=%lu)\n\n",
			opts->shim_dll_path, (unsigned long)GetLastError());
		return 0;
	}
	printf("  [PASS] Loaded %s\n", opts->shim_dll_path);

	Gl08ShimGetApiFn get_shim_api = NULL;
	smoke_load_proc(shim_mod, "GetApi", &get_shim_api);
	if (get_shim_api == NULL)
	{
		printf("  [FAIL] GetProcAddress(\"GetApi\") returned NULL (err=%lu)\n\n",
			(unsigned long)GetLastError());
		FreeLibrary(shim_mod);
		return 0;
	}
	printf("  [PASS] Resolved GetApi export\n");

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
 * CLI Parsing & Entrypoint
 * -------------------------------------------------------------------------- */

static void smoke_print_usage(const char *argv0)
{
	printf("Usage: %s [options]\n", argv0 ? argv0 : "gl08_smoke_test.exe");
	printf("  --core-dll <path>   Path to gl08_core.dll (default: gl08_core.dll)\n");
	printf("  --shim-dll <path>   Path to gl08_r.dll    (default: gl08_r.dll)\n");
	printf("  --headless          Do not create a hidden Win32 window (native_hwnd=0)\n");
	printf("  --skip-shim         Skip loading/checking gl08_r.dll GetApi()\n");
	printf("  --help, -h          Show this help text and exit 0\n");
}

static int smoke_parse_args(int argc, char **argv, SmokeOptions *opts, int *show_help)
{
	opts->core_dll_path = "gl08_core.dll";
	opts->shim_dll_path = "gl08_r.dll";
	opts->headless = 0;
	opts->skip_shim = 0;
	*show_help = 0;

	for (int i = 1; i < argc; ++i)
	{
		if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0)
		{
			*show_help = 1;
			return 1;
		}
		else if (strcmp(argv[i], "--headless") == 0)
		{
			opts->headless = 1;
		}
		else if (strcmp(argv[i], "--skip-shim") == 0)
		{
			opts->skip_shim = 1;
		}
		else if (strcmp(argv[i], "--core-dll") == 0)
		{
			if (i + 1 >= argc)
			{
				fprintf(stderr, "Missing argument for --core-dll\n");
				return 0;
			}
			opts->core_dll_path = argv[++i];
		}
		else if (strcmp(argv[i], "--shim-dll") == 0)
		{
			if (i + 1 >= argc)
			{
				fprintf(stderr, "Missing argument for --shim-dll\n");
				return 0;
			}
			opts->shim_dll_path = argv[++i];
		}
		else
		{
			fprintf(stderr, "Unknown option: %s\n", argv[i]);
			return 0;
		}
	}
	return 1;
}

int main(int argc, char **argv)
{
	SmokeOptions opts;
	int show_help = 0;

	if (!smoke_parse_args(argc, argv, &opts, &show_help))
	{
		smoke_print_usage(argc > 0 ? argv[0] : "gl08_smoke_test.exe");
		return 1;
	}
	if (show_help)
	{
		smoke_print_usage(argc > 0 ? argv[0] : "gl08_smoke_test.exe");
		return 0;
	}

	printf("GL08 Smoke Test Harness (ABI v%u, sizeof(Gl08CoreApi)=%u, sizeof(Gl08DeviceCaps)=%u)\n",
		GL08_ABI_VERSION,
		(unsigned)sizeof(Gl08CoreApi),
		(unsigned)sizeof(Gl08DeviceCaps));
	printf("Mode: %s, shim_check=%s\n\n",
		opts.headless ? "headless" : "hidden-window",
		opts.skip_shim ? "skip" : "enabled");

	SmokeProbeResult probe;
	smoke_probe_vulkan_and_wine(&probe);
	smoke_print_probe(&probe);

	int core_ok = smoke_test_core_dll(&opts, &probe);
	int shim_ok = smoke_test_shim_dll(&opts);

	printf("=== SUMMARY ===\n");
	printf("  vulkan_probe : %s\n", probe.vk_probe_ok ? "OK" : "UNAVAILABLE");
	printf("  core_dll     : %s\n", core_ok ? "PASS" : "FAIL");
	printf("  shim_dll     : %s\n", opts.skip_shim ? "SKIPPED" : (shim_ok ? "PASS" : "FAIL"));
	printf("  RESULT       : %s\n", (core_ok && shim_ok) ? "PASS" : "FAIL");
	fflush(stdout);

	return (core_ok && shim_ok) ? 0 : 1;
}
