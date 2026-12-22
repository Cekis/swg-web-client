#version 460

layout(location = 0) out vec3 vColor;

// Counter-clockwise in Vulkan NDC (+X right, +Y down) so default
// VK_FRONT_FACE_COUNTER_CLOCKWISE + VK_CULL_MODE_BACK_BIT keeps it visible.
const vec2 kPositions[3] = vec2[](
    vec2( 0.0, -0.5),
    vec2(-0.5,  0.5),
    vec2( 0.5,  0.5)
);

const vec3 kColors[3] = vec3[](
    vec3(1.0, 0.0, 0.0),
    vec3(0.0, 1.0, 0.0),
    vec3(0.0, 0.0, 1.0)
);

void main()
{
    uint idx = uint(gl_VertexIndex) % 3u;
    gl_Position = vec4(kPositions[idx], 0.0, 1.0);
    vColor = kColors[idx];
}
