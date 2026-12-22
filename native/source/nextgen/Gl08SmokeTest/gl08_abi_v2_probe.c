/* ==========================================================================
 *
 * gl08_abi_v2_probe.c
 *
 * Standalone read-only / unit-test Wave 4 Gl08Abi v1+v2 backward-compatibility
 * handshake harness for gl08_core.dll.
 *
 * Verifies:
 *   1. Exact compile-time and runtime layouts for Gl08CoreApi (v1: 720 B, 89 slots),
 *      Gl08CoreApiV2 (v2: 776 B, 96 slots), Gl08DeviceCaps (v1: 224 B),
 *      Gl08DeviceCapsV2 (v2: 256 B), and v2 supporting POD types.
 *   2. Loading gl08_core.dll and calling gl08_core_get_api(1, &api_v1) returns
 *      GL08_OK, abi_version = 1, struct_size = 720, and 89/89 non-null slots
 *      with intact post-struct guard bytes (zero overflow).
 *   3. Calling gl08_core_get_api(2, &api_v2) cleanly returns
 *      GL08_ERR_ABI_VERSION_MISMATCH (pre-v2 gl08_core_api.cpp) without
 *      touching the v2 tail [720..775], overflowing, or crashing.
 *   4. Defensive handshake edge cases (NULL out_api, undersized struct_size,
 *      requested_abi_version = 0 and 99).
 *
 * Strict constraints:
 *   - Pure C99, ZERO Vulkan headers, ZERO C++ / STL
 *   - Links only KERNEL32 (+ standard C runtime)
 *   - Read-only probe against gl08_core.dll (does NOT modify headers/core/shim)
 *
 * Exit code:
 *   - 0 ONLY when every check passes (or --help)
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
 * Compile-time ABI v1 + v2 Layout Assertions (Win64 PE32+)
 * -------------------------------------------------------------------------- */

#define PROBE_GUARD_BYTES     64u
#define PROBE_GUARD_BYTE      0xCCu
#define PROBE_V2_TAIL_BYTE_A  0xA5u
#define PROBE_V2_TAIL_BYTE_B  0x5Au
#define PROBE_EXPECTED_V1_SLOTS 89u
#define PROBE_EXPECTED_V2_SLOTS 96u

GL08_STATIC_ASSERT(sizeof(void *) == 8u, probe_expected_win64_ptr8);
GL08_STATIC_ASSERT(sizeof(Gl08Bool) == 4u, probe_gl08_bool_u32);
GL08_STATIC_ASSERT(GL08_ABI_VERSION_1 == 1u, probe_abi_v1_macro);
GL08_STATIC_ASSERT(GL08_ABI_VERSION_2 == 2u, probe_abi_v2_macro);
GL08_STATIC_ASSERT(GL08_ABI_VERSION == GL08_ABI_VERSION_1, probe_default_abi_v1);

GL08_STATIC_ASSERT(GL08_DEVICE_CAPS_V1_SIZE == 224u, probe_caps_v1_macro);
GL08_STATIC_ASSERT(GL08_DEVICE_CAPS_V2_SIZE == 256u, probe_caps_v2_macro);
GL08_STATIC_ASSERT(GL08_CORE_API_V1_SIZE == 720u, probe_api_v1_macro);
GL08_STATIC_ASSERT(GL08_CORE_API_V2_SIZE == 776u, probe_api_v2_macro);

/* Gl08DeviceCaps v1 & v2 prefix + appended fields */
GL08_STATIC_ASSERT(sizeof(Gl08DeviceCaps) == 224u, probe_caps_v1_sizeof);
GL08_STATIC_ASSERT(sizeof(Gl08DeviceCapsV2) == 256u, probe_caps_v2_sizeof);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, base) == 0u, probe_caps_v2_base_off);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, pci_vendor_id) == 224u, probe_caps_v2_vid);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, pci_device_id) == 228u, probe_caps_v2_did);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, driver_version_raw) == 232u, probe_caps_v2_drv);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, has_dynamic_rendering) == 236u, probe_caps_v2_dyn);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, has_synchronization2) == 240u, probe_caps_v2_sync2);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, has_buffer_device_address) == 244u, probe_caps_v2_bda);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, has_fragment_shading_rate) == 248u, probe_caps_v2_fsr);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, has_nvx_binary_import) == 252u, probe_caps_v2_nvx);

/* Gl08CoreApi v1 & v2 prefix + appended slots 89..95 */
GL08_STATIC_ASSERT(sizeof(Gl08CoreApi) == 720u, probe_api_v1_sizeof);
GL08_STATIC_ASSERT(sizeof(Gl08CoreApiV2) == 776u, probe_api_v2_sizeof);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, struct_size) == 0u, probe_api_v1_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, abi_version) == 4u, probe_api_v1_version_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, verify) == 8u, probe_api_v1_verify_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, base) == 0u, probe_api_v2_base_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, set_depth_bias) == 720u, probe_api_v2_slot89);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, set_clip_plane) == 728u, probe_api_v2_slot90);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, set_clip_plane_enable) == 736u, probe_api_v2_slot91);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, get_primary_depth_texture) == 744u, probe_api_v2_slot92);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, copy_texture_region) == 752u, probe_api_v2_slot93);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, set_pbr_material_table) == 760u, probe_api_v2_slot94);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, set_upscaler_mode) == 768u, probe_api_v2_slot95);

GL08_STATIC_ASSERT(((sizeof(Gl08CoreApi) - offsetof(Gl08CoreApi, verify)) / sizeof(void *)) == PROBE_EXPECTED_V1_SLOTS,
	probe_api_v1_slot_count);
GL08_STATIC_ASSERT(((sizeof(Gl08CoreApiV2) - offsetof(Gl08CoreApiV2, base.verify)) / sizeof(void *)) == PROBE_EXPECTED_V2_SLOTS,
	probe_api_v2_slot_count);

/* Supporting v2 POD structs */
GL08_STATIC_ASSERT(sizeof(Gl08PbrMaterialEntry) == 88u, probe_pbr_entry_sizeof);
GL08_STATIC_ASSERT(sizeof(Gl08PbrMaterialTableDesc) == 24u, probe_pbr_table_sizeof);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerModeDesc) == 32u, probe_upscaler_mode_sizeof);
GL08_STATIC_ASSERT(sizeof(Gl08TextureCopyRegionDesc) == 72u, probe_tex_copy_region_sizeof);

/* Append-only Gl08UpscalerType values */
GL08_STATIC_ASSERT(GL08_UPSCALER_TSR == 6, probe_upscaler_tsr);
GL08_STATIC_ASSERT(GL08_UPSCALER_TAA == 7, probe_upscaler_taa);
GL08_STATIC_ASSERT(GL08_UPSCALER_SPATIAL_CAS == 8, probe_upscaler_spatial_cas);
GL08_STATIC_ASSERT(GL08_UPSCALER_AUTO == 9, probe_upscaler_auto);

/* --------------------------------------------------------------------------
 * Guarded Buffers & Helper Types
 * -------------------------------------------------------------------------- */

typedef struct ProbeGuardedV1
{
	Gl08CoreApi api;
	uint8_t     guard[PROBE_GUARD_BYTES];
} ProbeGuardedV1;

typedef struct ProbeGuardedV2
{
	Gl08CoreApiV2 api;
	uint8_t       guard[PROBE_GUARD_BYTES];
} ProbeGuardedV2;

typedef struct ProbeStats
{
	int passed;
	int failed;
} ProbeStats;

typedef const char *(GL08_CALL *WineGetVersionFn)(void);

/* --------------------------------------------------------------------------
 * Utilities
 * -------------------------------------------------------------------------- */

static void probe_pass(ProbeStats *stats, const char *msg)
{
	++stats->passed;
	printf("  [PASS] %s\n", msg);
}

static void probe_fail(ProbeStats *stats, const char *msg)
{
	++stats->failed;
	printf("  [FAIL] %s\n", msg);
}

static const char *probe_result_str(Gl08Result r)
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

static void probe_load_proc(HMODULE mod, const char *name, void *out_fn_ptr)
{
	FARPROC p = GetProcAddress(mod, name);
	memcpy(out_fn_ptr, &p, sizeof(p));
}

static size_t probe_check_byte_pattern(const uint8_t *buf, size_t len, uint8_t expected, size_t *first_bad_off)
{
	size_t bad = 0u;
	for (size_t i = 0u; i < len; ++i)
	{
		if (buf[i] != expected)
		{
			if (bad == 0u && first_bad_off != NULL)
				*first_bad_off = i;
			++bad;
		}
	}
	return bad;
}

static void probe_audit_v1_vtable(const Gl08CoreApi *api, size_t *out_non_null, size_t *out_total, size_t *out_first_null)
{
	const size_t ptr_offset = offsetof(Gl08CoreApi, verify);
	const size_t total = (sizeof(Gl08CoreApi) - ptr_offset) / sizeof(void *);
	const uint8_t *base = (const uint8_t *)api + ptr_offset;
	size_t non_null = 0u;
	size_t first_null = total;

	for (size_t i = 0u; i < total; ++i)
	{
		void *fn = NULL;
		memcpy(&fn, base + i * sizeof(void *), sizeof(void *));
		if (fn != NULL)
			++non_null;
		else if (first_null == total)
			first_null = i;
	}

	*out_non_null = non_null;
	*out_total = total;
	if (out_first_null != NULL)
		*out_first_null = first_null;
}

static void probe_print_runtime_info(void)
{
	HMODULE ntdll = GetModuleHandleA("ntdll.dll");
	const char *wine_ver = NULL;
	if (ntdll != NULL)
	{
		WineGetVersionFn fn = NULL;
		probe_load_proc(ntdll, "wine_get_version", &fn);
		if (fn != NULL)
			wine_ver = fn();
	}
	printf("=== Runtime Environment ===\n");
	printf("  arch              : x86_64 (sizeof(void*)=%zu)\n", sizeof(void *));
	printf("  wine_runtime      : %s\n", wine_ver ? wine_ver : "native Windows / unknown");
	printf("\n");
}

/* --------------------------------------------------------------------------
 * Test 1: Compile-time / Runtime v1+v2 ABI Layout Verification
 * -------------------------------------------------------------------------- */

static void probe_test_layouts(ProbeStats *stats)
{
	char msg[256];
	printf("=== Test 1: Gl08Abi v1+v2 Struct & Vtable Layout ===\n");

	if (sizeof(Gl08CoreApi) == 720u && sizeof(Gl08CoreApiV2) == 776u &&
	    offsetof(Gl08CoreApiV2, base) == 0u)
	{
		snprintf(msg, sizeof(msg),
			"Gl08CoreApi=%zu B (v1, %u slots), Gl08CoreApiV2=%zu B (v2, %u slots), base offset=%zu",
			sizeof(Gl08CoreApi), PROBE_EXPECTED_V1_SLOTS,
			sizeof(Gl08CoreApiV2), PROBE_EXPECTED_V2_SLOTS,
			offsetof(Gl08CoreApiV2, base));
		probe_pass(stats, msg);
	}
	else
	{
		snprintf(msg, sizeof(msg),
			"Gl08CoreApi/V2 layout mismatch: v1=%zu, v2=%zu, base_off=%zu",
			sizeof(Gl08CoreApi), sizeof(Gl08CoreApiV2), offsetof(Gl08CoreApiV2, base));
		probe_fail(stats, msg);
	}

	if (sizeof(Gl08DeviceCaps) == 224u && sizeof(Gl08DeviceCapsV2) == 256u &&
	    offsetof(Gl08DeviceCapsV2, base) == 0u)
	{
		snprintf(msg, sizeof(msg),
			"Gl08DeviceCaps=%zu B (v1), Gl08DeviceCapsV2=%zu B (v2), base offset=%zu, tail=%zu B",
			sizeof(Gl08DeviceCaps), sizeof(Gl08DeviceCapsV2),
			offsetof(Gl08DeviceCapsV2, base),
			sizeof(Gl08DeviceCapsV2) - sizeof(Gl08DeviceCaps));
		probe_pass(stats, msg);
	}
	else
	{
		snprintf(msg, sizeof(msg),
			"Gl08DeviceCaps/V2 layout mismatch: v1=%zu, v2=%zu, base_off=%zu",
			sizeof(Gl08DeviceCaps), sizeof(Gl08DeviceCapsV2), offsetof(Gl08DeviceCapsV2, base));
		probe_fail(stats, msg);
	}

	if (sizeof(Gl08PbrMaterialEntry) == 88u &&
	    sizeof(Gl08PbrMaterialTableDesc) == 24u &&
	    sizeof(Gl08UpscalerModeDesc) == 32u &&
	    sizeof(Gl08TextureCopyRegionDesc) == 72u)
	{
		snprintf(msg, sizeof(msg),
			"v2 POD sizes match (PbrEntry=%zu, PbrTable=%zu, UpscalerMode=%zu, TexCopyRegion=%zu)",
			sizeof(Gl08PbrMaterialEntry),
			sizeof(Gl08PbrMaterialTableDesc),
			sizeof(Gl08UpscalerModeDesc),
			sizeof(Gl08TextureCopyRegionDesc));
		probe_pass(stats, msg);
	}
	else
	{
		probe_fail(stats, "v2 supporting POD size mismatch");
	}

	printf("\n");
}

/* --------------------------------------------------------------------------
 * Test 2: Live gl08_core.dll v1 + v2 Handshake Tests
 * -------------------------------------------------------------------------- */

static void probe_test_dll_handshakes(ProbeStats *stats, const char *core_dll_path)
{
	char msg[320];
	HMODULE core_mod = NULL;
	Gl08CoreGetApiFn get_api_v1 = NULL;
	Gl08CoreGetApiV2Fn get_api_v2 = NULL;

	printf("=== Test 2: Live gl08_core.dll Handshake (%s) ===\n", core_dll_path);

	core_mod = LoadLibraryA(core_dll_path);
	if (core_mod == NULL)
	{
		snprintf(msg, sizeof(msg), "LoadLibraryA(\"%s\") failed (GetLastError=%lu)",
			core_dll_path, (unsigned long)GetLastError());
		probe_fail(stats, msg);
		printf("\n");
		return;
	}
	snprintf(msg, sizeof(msg), "Loaded %s", core_dll_path);
	probe_pass(stats, msg);

	probe_load_proc(core_mod, "gl08_core_get_api", &get_api_v1);
	probe_load_proc(core_mod, "gl08_core_get_api", &get_api_v2);
	if (get_api_v1 == NULL || get_api_v2 == NULL)
	{
		snprintf(msg, sizeof(msg), "GetProcAddress(\"gl08_core_get_api\") failed (err=%lu)",
			(unsigned long)GetLastError());
		probe_fail(stats, msg);
		FreeLibrary(core_mod);
		printf("\n");
		return;
	}
	probe_pass(stats, "Resolved gl08_core_get_api export");

	/* --- 2a. v1 handshake with zero-initialized Gl08CoreApi --- */
	ProbeGuardedV1 v1_zero;
	memset(&v1_zero.api, 0, sizeof(v1_zero.api));
	memset(v1_zero.guard, PROBE_GUARD_BYTE, sizeof(v1_zero.guard));

	Gl08Result r = get_api_v1(GL08_ABI_VERSION_1, &v1_zero.api);
	size_t bad_off = 0u;
	size_t bad_guard = probe_check_byte_pattern(v1_zero.guard, sizeof(v1_zero.guard), PROBE_GUARD_BYTE, &bad_off);
	size_t non_null = 0u, total = 0u, first_null = 0u;
	probe_audit_v1_vtable(&v1_zero.api, &non_null, &total, &first_null);

	if (r == GL08_OK &&
	    v1_zero.api.abi_version == GL08_ABI_VERSION_1 &&
	    v1_zero.api.struct_size == GL08_CORE_API_V1_SIZE &&
	    non_null == PROBE_EXPECTED_V1_SLOTS &&
	    total == PROBE_EXPECTED_V1_SLOTS &&
	    bad_guard == 0u)
	{
		snprintf(msg, sizeof(msg),
			"v1 handshake (zero-init): result=%s, abi_version=%u, struct_size=%u, slots=%zu/%zu, guard=64/64 intact",
			probe_result_str(r), v1_zero.api.abi_version, v1_zero.api.struct_size, non_null, total);
		probe_pass(stats, msg);
	}
	else
	{
		snprintf(msg, sizeof(msg),
			"v1 handshake (zero-init): result=%s (%d), abi_version=%u, struct_size=%u, slots=%zu/%zu (first_null=%zu), bad_guard=%zu (first_off=%zu)",
			probe_result_str(r), (int)r, v1_zero.api.abi_version, v1_zero.api.struct_size,
			non_null, total, first_null, bad_guard, bad_off);
		probe_fail(stats, msg);
	}

	/* --- 2b. v1 handshake with pre-filled struct_size = 720 --- */
	ProbeGuardedV1 v1_sized;
	memset(&v1_sized.api, 0, sizeof(v1_sized.api));
	memset(v1_sized.guard, PROBE_GUARD_BYTE, sizeof(v1_sized.guard));
	v1_sized.api.struct_size = (uint32_t)sizeof(Gl08CoreApi);

	r = get_api_v1(GL08_ABI_VERSION_1, &v1_sized.api);
	bad_guard = probe_check_byte_pattern(v1_sized.guard, sizeof(v1_sized.guard), PROBE_GUARD_BYTE, &bad_off);
	probe_audit_v1_vtable(&v1_sized.api, &non_null, &total, &first_null);

	if (r == GL08_OK &&
	    v1_sized.api.abi_version == GL08_ABI_VERSION_1 &&
	    v1_sized.api.struct_size == GL08_CORE_API_V1_SIZE &&
	    non_null == PROBE_EXPECTED_V1_SLOTS &&
	    bad_guard == 0u &&
	    memcmp(&v1_zero.api, &v1_sized.api, sizeof(Gl08CoreApi)) == 0)
	{
		snprintf(msg, sizeof(msg),
			"v1 handshake (struct_size=720): result=%s, slots=%zu/%zu, matches zero-init byte-for-byte, guard=64/64 intact",
			probe_result_str(r), non_null, total);
		probe_pass(stats, msg);
	}
	else
	{
		snprintf(msg, sizeof(msg),
			"v1 handshake (struct_size=720) failed: result=%s (%d), abi_version=%u, struct_size=%u, slots=%zu/%zu, bad_guard=%zu",
			probe_result_str(r), (int)r, v1_sized.api.abi_version, v1_sized.api.struct_size,
			non_null, total, bad_guard);
		probe_fail(stats, msg);
	}

	/* --- 2c. v2 handshake (zero-init v1 prefix, canary-filled v2 tail & post-struct guard) --- */
	const size_t v2_tail_off = sizeof(Gl08CoreApi);
	const size_t v2_tail_len = sizeof(Gl08CoreApiV2) - sizeof(Gl08CoreApi);
	ProbeGuardedV2 v2_zero;
	memset(&v2_zero.api.base, 0, sizeof(v2_zero.api.base));
	memset((uint8_t *)&v2_zero.api + v2_tail_off, PROBE_V2_TAIL_BYTE_A, v2_tail_len);
	memset(v2_zero.guard, PROBE_GUARD_BYTE, sizeof(v2_zero.guard));

	r = get_api_v2(GL08_ABI_VERSION_2, &v2_zero.api);
	size_t bad_tail_off = 0u;
	size_t bad_tail = probe_check_byte_pattern(
		(const uint8_t *)&v2_zero.api + v2_tail_off, v2_tail_len, PROBE_V2_TAIL_BYTE_A, &bad_tail_off);
	bad_guard = probe_check_byte_pattern(v2_zero.guard, sizeof(v2_zero.guard), PROBE_GUARD_BYTE, &bad_off);

	if (r == GL08_ERR_ABI_VERSION_MISMATCH &&
	    v2_zero.api.base.abi_version == GL08_ABI_VERSION_1 &&
	    v2_zero.api.base.struct_size == GL08_CORE_API_V1_SIZE &&
	    bad_tail == 0u &&
	    bad_guard == 0u)
	{
		snprintf(msg, sizeof(msg),
			"v2 handshake (zero-init): result=%s (%d), reported v%u/%u B, v2 tail=%zu/%zu untouched (0x%02X), guard=64/64 intact",
			probe_result_str(r), (int)r,
			v2_zero.api.base.abi_version, v2_zero.api.base.struct_size,
			v2_tail_len, v2_tail_len, PROBE_V2_TAIL_BYTE_A);
		probe_pass(stats, msg);
	}
	else
	{
		snprintf(msg, sizeof(msg),
			"v2 handshake (zero-init) unexpected: result=%s (%d), reported v%u/%u B, bad_tail=%zu (off+%zu), bad_guard=%zu (off+%zu)",
			probe_result_str(r), (int)r,
			v2_zero.api.base.abi_version, v2_zero.api.base.struct_size,
			bad_tail, bad_tail_off, bad_guard, bad_off);
		probe_fail(stats, msg);
	}

	/* --- 2d. v2 handshake (pre-filled struct_size = 776, canary-filled v2 tail & guard) --- */
	ProbeGuardedV2 v2_sized;
	memset(&v2_sized.api.base, 0, sizeof(v2_sized.api.base));
	memset((uint8_t *)&v2_sized.api + v2_tail_off, PROBE_V2_TAIL_BYTE_B, v2_tail_len);
	memset(v2_sized.guard, PROBE_GUARD_BYTE, sizeof(v2_sized.guard));
	v2_sized.api.base.struct_size = (uint32_t)sizeof(Gl08CoreApiV2);

	r = get_api_v2(GL08_ABI_VERSION_2, &v2_sized.api);
	bad_tail = probe_check_byte_pattern(
		(const uint8_t *)&v2_sized.api + v2_tail_off, v2_tail_len, PROBE_V2_TAIL_BYTE_B, &bad_tail_off);
	bad_guard = probe_check_byte_pattern(v2_sized.guard, sizeof(v2_sized.guard), PROBE_GUARD_BYTE, &bad_off);

	if (r == GL08_ERR_ABI_VERSION_MISMATCH &&
	    v2_sized.api.base.abi_version == GL08_ABI_VERSION_1 &&
	    v2_sized.api.base.struct_size == GL08_CORE_API_V1_SIZE &&
	    bad_tail == 0u &&
	    bad_guard == 0u)
	{
		snprintf(msg, sizeof(msg),
			"v2 handshake (struct_size=776): result=%s (%d), reported v%u/%u B, v2 tail=%zu/%zu untouched (0x%02X), guard=64/64 intact",
			probe_result_str(r), (int)r,
			v2_sized.api.base.abi_version, v2_sized.api.base.struct_size,
			v2_tail_len, v2_tail_len, PROBE_V2_TAIL_BYTE_B);
		probe_pass(stats, msg);
	}
	else
	{
		snprintf(msg, sizeof(msg),
			"v2 handshake (struct_size=776) unexpected: result=%s (%d), reported v%u/%u B, bad_tail=%zu (off+%zu), bad_guard=%zu (off+%zu)",
			probe_result_str(r), (int)r,
			v2_sized.api.base.abi_version, v2_sized.api.base.struct_size,
			bad_tail, bad_tail_off, bad_guard, bad_off);
		probe_fail(stats, msg);
	}

	/* --- 2e. Defensive negative handshake cases --- */
	r = get_api_v1(GL08_ABI_VERSION_1, NULL);
	if (r == GL08_ERR_INVALID_ARG)
		probe_pass(stats, "negative: gl08_core_get_api(1, NULL) -> GL08_ERR_INVALID_ARG");
	else
	{
		snprintf(msg, sizeof(msg), "negative: gl08_core_get_api(1, NULL) returned %s (%d)", probe_result_str(r), (int)r);
		probe_fail(stats, msg);
	}

	r = get_api_v2(GL08_ABI_VERSION_2, NULL);
	if (r == GL08_ERR_INVALID_ARG)
		probe_pass(stats, "negative: gl08_core_get_api(2, NULL) -> GL08_ERR_INVALID_ARG");
	else
	{
		snprintf(msg, sizeof(msg), "negative: gl08_core_get_api(2, NULL) returned %s (%d)", probe_result_str(r), (int)r);
		probe_fail(stats, msg);
	}

	ProbeGuardedV1 undersized;
	memset(&undersized.api, 0x77, sizeof(undersized.api));
	memset(undersized.guard, PROBE_GUARD_BYTE, sizeof(undersized.guard));
	undersized.api.struct_size = 16u;
	r = get_api_v1(GL08_ABI_VERSION_1, &undersized.api);
	size_t bad_undersized_tail = probe_check_byte_pattern(
		(const uint8_t *)&undersized.api + sizeof(uint32_t),
		sizeof(undersized.api) - sizeof(uint32_t), 0x77u, &bad_off);
	bad_guard = probe_check_byte_pattern(undersized.guard, sizeof(undersized.guard), PROBE_GUARD_BYTE, NULL);
	if (r == GL08_ERR_INVALID_ARG && bad_undersized_tail == 0u && bad_guard == 0u)
		probe_pass(stats, "negative: undersized struct_size=16 -> GL08_ERR_INVALID_ARG, body & guard untouched");
	else
	{
		snprintf(msg, sizeof(msg), "negative: undersized struct_size=16 returned %s (%d), bad_tail=%zu, bad_guard=%zu",
			probe_result_str(r), (int)r, bad_undersized_tail, bad_guard);
		probe_fail(stats, msg);
	}

	const uint32_t bad_versions[2] = { 0u, 99u };
	for (size_t i = 0u; i < 2u; ++i)
	{
		ProbeGuardedV1 neg_ver;
		memset(&neg_ver.api, 0, sizeof(neg_ver.api));
		memset(neg_ver.guard, PROBE_GUARD_BYTE, sizeof(neg_ver.guard));
		r = get_api_v1(bad_versions[i], &neg_ver.api);
		bad_guard = probe_check_byte_pattern(neg_ver.guard, sizeof(neg_ver.guard), PROBE_GUARD_BYTE, NULL);
		if (r == GL08_ERR_ABI_VERSION_MISMATCH &&
		    neg_ver.api.abi_version == GL08_ABI_VERSION_1 &&
		    neg_ver.api.struct_size == GL08_CORE_API_V1_SIZE &&
		    bad_guard == 0u)
		{
			snprintf(msg, sizeof(msg),
				"negative: requested_abi_version=%u -> GL08_ERR_ABI_VERSION_MISMATCH, reported v%u/%u B, guard intact",
				bad_versions[i], neg_ver.api.abi_version, neg_ver.api.struct_size);
			probe_pass(stats, msg);
		}
		else
		{
			snprintf(msg, sizeof(msg),
				"negative: requested_abi_version=%u returned %s (%d), reported v%u/%u B, bad_guard=%zu",
				bad_versions[i], probe_result_str(r), (int)r,
				neg_ver.api.abi_version, neg_ver.api.struct_size, bad_guard);
			probe_fail(stats, msg);
		}
	}

	FreeLibrary(core_mod);
	probe_pass(stats, "FreeLibrary(gl08_core.dll) completed cleanly");
	printf("\n");
}

/* --------------------------------------------------------------------------
 * CLI & Entrypoint
 * -------------------------------------------------------------------------- */

static void probe_print_usage(const char *argv0)
{
	printf("Usage: %s [options]\n", argv0 ? argv0 : "gl08_abi_v2_probe.exe");
	printf("Options:\n");
	printf("  --core-dll <path>  Path to gl08_core.dll (default: ..\\Gl08Core\\build\\gl08_core.dll)\n");
	printf("  --headless         Accepted for run_wine_smoke.sh compatibility (always headless)\n");
	printf("  --skip-shim        Accepted for run_wine_smoke.sh compatibility (shim not loaded)\n");
	printf("  --help, -h         Show this help text and exit 0\n");
}

int main(int argc, char **argv)
{
	const char *core_dll_path = "..\\Gl08Core\\build\\gl08_core.dll";

	for (int i = 1; i < argc; ++i)
	{
		if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0)
		{
			probe_print_usage(argv[0]);
			return 0;
		}
		else if (strcmp(argv[i], "--core-dll") == 0 && i + 1 < argc)
		{
			core_dll_path = argv[++i];
		}
		else if (strcmp(argv[i], "--headless") == 0 || strcmp(argv[i], "--skip-shim") == 0)
		{
			/* Compatibility flags accepted when launched via run_wine_smoke.sh */
		}
		else
		{
			printf("ERROR: Unknown or incomplete argument: %s\n", argv[i]);
			probe_print_usage(argv[0]);
			return 1;
		}
	}

	printf("================================================================\n");
	printf("  Wave 4 Gl08Abi v1+v2 Backward-Compat Handshake Harness\n");
	printf("================================================================\n\n");

	probe_print_runtime_info();

	ProbeStats stats;
	stats.passed = 0;
	stats.failed = 0;

	probe_test_layouts(&stats);
	probe_test_dll_handshakes(&stats, core_dll_path);

	printf("=== Summary ===\n");
	printf("  passed : %d\n", stats.passed);
	printf("  failed : %d\n", stats.failed);
	printf("  status : %s\n", (stats.failed == 0) ? "PASS" : "FAIL");
	fflush(stdout);

	return (stats.failed == 0) ? 0 : 1;
}
