// Variant of the contact program for webShadowSmoothEdge: a soft edge of constant width on the ground, five map points
// wide, instead of the steps of single points. 25 reads instead of nine. Bars and gaps up to three points wide keep the shipped edge.
static char const smoothWide[]=R"SSAO(
    vec2 w0 = (0.5-d)*(0.5-d)*(0.5-d)*(0.5-d)/24.0;
    vec2 w4 = (0.5+d)*(0.5+d)*(0.5+d)*(0.5+d)/24.0;
    vec2 w1 = (19.0/96.0)+d*(-11.0/24.0+d*(0.25+d*(1.0/6.0-d/6.0)));
    vec2 w3 = (19.0/96.0)+d*(11.0/24.0+d*(0.25+d*(-1.0/6.0-d/6.0)));
    vec2 w2 = 1.0-w0-w1-w3-w4;
    float wx[5] = float[5](w0.x,w1.x,w2.x,w3.x,w4.x);
    float wy[5] = float[5](w0.y,w1.y,w2.y,w3.y,w4.y);
    float wide = 0.0;
    vec4 near = vec4(0.0), away = vec4(0.0);
    for (int j = 0; j < 5; ++j) for (int i = 0; i < 5; ++i)
    {
        vec2 o = vec2(float(i-2),float(j-2));
        float stored = (i > 0 && i < 4 && j > 0 && j < 4) ? 0.0 : tileTap(vec4(mid+o*pitch,0,0)).r;
        float hit;
        if (j == 1 && i > 0 && i < 4) hit = a[i-1];
        else if (j == 2 && i > 0 && i < 4) hit = b[i-1];
        else if (j == 3 && i > 0 && i < 4) hit = c[i-1];
        else hit = saturate((min(cap,plane-dot(grad,t-0.5)+dot(grad,o))-stored)*2000.0);
        wide += wx[i]*wy[j]*hit;
        if (j > 0 && j < 4) { if (i == 0) near.x += hit; if (i == 4) away.x += hit; }
        if (i > 0 && i < 4) { if (j == 0) near.y += hit; if (j == 4) away.y += hit; }
        if (i+j < 2) near.z += hit;
        if (i+j > 6) away.z += hit;
        if (i-j > 2) near.w += hit;
        if (j-i > 2) away.w += hit;
    }
    near /= 3.0;
    away /= 3.0;
    vec4 both = max((1.0-near)*(1.0-away),near*away); // sun on both sides, or shadow on both sides of a narrow gap
    float bar = max(max(both.x,both.y),max(both.z,both.w));
    coverage = mix(wide,coverage,smoothstep(0.1,0.5,bar));
)SSAO";
static std::string smoothText(std::string const&shipped){
 std::string s(shipped);
 char const*const at="    float direct = saturate(facing*(1.8-0.175*spanScale));\n";
 return followSwap(s,at,(std::string(smoothWide)+at).c_str())?s:shipped;
}
