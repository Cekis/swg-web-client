// ShaderPrimitiveSet.cpp, [NextGen/Materials] reliefFromMeshLayout: which set of a mesh holds the relief directions. The functions are
// taken from the source; mesh and material are small stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { source, definition, needsCompiler, run } from './native-cpp-unit.mjs';

const text = source('source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSet.cpp');

const code = on => `
#include <cstdio>
#include <cstring>
#include <cmath>
#include <vector>
typedef unsigned char uint8; typedef unsigned Tag; typedef unsigned short Index;
Tag const TAG_DOT3 = 1, TAG_NRML = 2, TAG_CNRM = 3, TAG_MAIN = 4;
#define IGNORE_RETURN(a) (void)(a)
struct ConfigFile { static bool getKeyBool(char const *, char const *, bool) { return ${on}; } };
struct Vector {
  float x = 0, y = 0, z = 0; Vector() {} Vector(float a, float b, float c) : x(a), y(b), z(c) {}
  Vector operator-(Vector o) const { return {x - o.x, y - o.y, z - o.z}; } Vector operator-() const { return {-x, -y, -z}; } Vector operator*(float s) const { return {x * s, y * s, z * s}; }
  Vector &operator+=(Vector o) { x += o.x; y += o.y; z += o.z; return *this; } float dot(Vector o) const { return x * o.x + y * o.y + z * o.z; }
  Vector cross(Vector o) const { return {y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x}; } float magnitude() const { return sqrtf(dot(*this)); }
  bool normalize() { float m = magnitude(); if (m < 1e-5f) return false; x /= m; y /= m; z /= m; return true; }
};
// a flat square in x and y; its picture runs along x. A set of 2 numbers is the picture, 4 are directions: along x (good) or z (bad)
struct StaticVertexBuffer; struct VertexBufferReadIterator {
  StaticVertexBuffer const *b; int i; VertexBufferReadIterator operator+(int k) const { return {b, i + k}; }
  Vector getPosition() const { return Vector(i & 1, i >> 1, 0); }
  void getTextureCoordinates(int, float &a) const { a = i & 1; } void getTextureCoordinates(int, float &a, float &b) const { a = i & 1; b = i >> 1; }
  void getTextureCoordinates(int, float &a, float &b, float &c) const { a = 1; b = c = 0; } void getTextureCoordinates(int s, float &a, float &b, float &c, float &d) const;
};
struct StaticVertexBuffer {
  std::vector<int> d; bool good; mutable int locks = 0; void lockReadOnly() const { ++locks; } void unlock() const { --locks; }
  int getNumberOfTextureCoordinateSets() const { return d.size(); } int getTextureCoordinateSetDimension(int i) const { return d.at(i); } VertexBufferReadIterator beginReadOnly() const { return {this, 0}; }
};
void VertexBufferReadIterator::getTextureCoordinates(int, float &a, float &b, float &c, float &d) const { a = this->b->good; b = 0; c = !this->b->good; d = 1; }
struct StaticIndexBuffer { int getNumberOfIndices() const { return 6; } void lockReadOnly() const {} void unlock() const {} Index const *beginReadOnly() const { static Index const i[] = {0, 1, 2, 1, 3, 2}; return i; } };
struct StaticShader { int dot3; bool getTextureCoordinateSet(Tag t, uint8 &s) const { if (t == TAG_DOT3) { s = dot3; return dot3 >= 0; } s = 0; return t == TAG_MAIN; } };
${definition(text, 'static bool measureReliefSets')}
${definition(text, 'static int misplacedReliefSet')}
int main() {
  struct { std::vector<int> d; int dot3; bool good; } const cases[] = {
    {{2, 2, 4}, 1, true}, {{2, 2, 4}, 4, true}, {{2, 4}, 2, true}, {{2, 2, 4}, 1, false},
    {{2, 2, 4}, 2, true}, {{2, 3}, 1, true}, {{2, 4, 4}, 0, true}, {{2, 2}, 1, true}, {{2, 4}, -1, true}, {{}, 1, true} };
  for (auto const &c : cases) { StaticVertexBuffer v{c.d, c.good}; StaticIndexBuffer i; StaticShader s{c.dot3}; printf("%d%s ", misplacedReliefSet(s, &v, &i), v.locks ? " locked" : ""); }
  puts("");
}`;

test('the right set is found, and doubtful meshes are left alone', needsCompiler, () => {
  // extra picture set; material counts too far (twice); the found set follows the picture worse; right already (twice); two sets that could be meant; none; no relief; no sets
  assert.deepEqual(run(code(true), ['-fsanitize=address,undefined'])[0].trim().split(' ').map(Number), [2, 2, 1, -1, -1, -1, -1, -1, -1, -1]);
});

test('switched off nothing is touched; only the HD settings switch it on', needsCompiler, () => {
  assert.deepEqual(new Set(run(code(false))[0].trim().split(' ')), new Set(['-1']));
  assert.match(text, /getKeyBool\("NextGen\/Materials", "reliefFromMeshLayout", false\)/);
  const settings = readFileSync(new URL('../hd/remaster_gfx.cfg', import.meta.url), 'utf8');
  assert.match(settings.slice(settings.indexOf('[NextGen/Materials]')).split('\n[')[0], /^reliefFromMeshLayout=1$/m);
});
