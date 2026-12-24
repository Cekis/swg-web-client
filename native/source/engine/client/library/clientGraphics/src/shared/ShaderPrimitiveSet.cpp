// ======================================================================
//
// ShaderPrimitiveSet.cpp
// Copyright 2000 - 2002, Sony Online Entertainment Inc.
// All Rights Reserved.
//
// ======================================================================

#include "clientGraphics/FirstClientGraphics.h"
#include "clientGraphics/ShaderPrimitiveSet.h"

#include "clientGraphics/Graphics.h"
#include "clientGraphics/ShaderPrimitive.h"
#include "clientGraphics/ShaderPrimitiveSetTemplate.h"
#include "clientGraphics/ShaderPrimitiveSorter.h"
#include "clientGraphics/StaticShader.h"
#include "clientGraphics/StaticVertexBuffer.h"
#include "clientGraphics/StaticIndexBuffer.h"
#include "sharedCollision/CollisionInfo.h"
#include "sharedDebug/Profiler.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/ConfigFileEdition.h"
#include "sharedFoundation/ExitChain.h"
#include "sharedFoundation/PointerDeleter.h"
#include "sharedMath/Transform.h"
#include "sharedFoundation/MemoryBlockManager.h"
#include "sharedObject/AlterResult.h"
#include "sharedObject/Appearance.h"
#include "sharedObject/AppearanceTemplate.h"

#include <vector>
#include <algorithm>
#include <typeinfo>

// ======================================================================

Tag const TAG_DOT3 = TAG(D,O,T,3);
Tag const TAG_NRML = TAG(N,R,M,L);
Tag const TAG_CNRM = TAG(C,N,R,M);
Tag const TAG_MAIN = TAG(M,A,I,N);

// ----------------------------------------------------------------------
// The surface over which a texture coordinate set, read as relief directions, follows the picture (within 45 degrees),
// for that set and for another, from up to 512 triangles all over the mesh. False if the picture has no direction there.

static bool measureReliefSets(StaticVertexBuffer const &vb, StaticIndexBuffer const &ib, int const pictureSet, int const (&sets)[2], float (&fitting)[2])
{
	int const triangles = ib.getNumberOfIndices() / 3;
	int const step = 1 + triangles / 512;
	float measured = 0.f;
	fitting[0] = fitting[1] = 0.f;

	vb.lockReadOnly();
	ib.lockReadOnly();
	VertexBufferReadIterator const first = vb.beginReadOnly();
	Index const *const indices = ib.beginReadOnly();
	for (int t = 0; t < triangles; t += step)
	{
		Vector position[3];
		float u[3], v[3];
		for (int k = 0; k < 3; ++k)
		{
			VertexBufferReadIterator const corner = first + indices[3 * t + k];
			position[k] = corner.getPosition();
			corner.getTextureCoordinates(pictureSet, u[k], v[k]);
		}

		Vector const a = position[1] - position[0];
		Vector const b = position[2] - position[0];
		float const across = (u[1] - u[0]) * (v[2] - v[0]) - (v[1] - v[0]) * (u[2] - u[0]);
		float const surface = a.cross(b).magnitude();
		Vector along = a * (v[2] - v[0]) - b * (v[1] - v[0]);
		if (across == 0.f || !(surface > 0.f) || !along.normalize())
			continue;
		if (across < 0.f)
			along = -along;

		measured += surface;
		for (int s = 0; s < 2; ++s)
		{
			Vector read;
			for (int k = 0; k < 3; ++k)
			{
				VertexBufferReadIterator const corner = first + indices[3 * t + k];
				float x = 0.f, y = 0.f, z = 0.f, w = 0.f;
				switch (vb.getTextureCoordinateSetDimension(sets[s]))
				{
				case 1: corner.getTextureCoordinates(sets[s], x); break;
				case 2: corner.getTextureCoordinates(sets[s], x, y); break;
				case 3: corner.getTextureCoordinates(sets[s], x, y, z); break;
				default: corner.getTextureCoordinates(sets[s], x, y, z, w); break;
				}
				read += Vector(x, y, z);
			}
			if (read.normalize() && read.dot(along) > 0.707f)
				fitting[s] += surface;
		}
	}
	ib.unlock();
	vb.unlock();
	return measured > 0.f;
}

// ----------------------------------------------------------------------
// The texture coordinate set that really holds a mesh's relief directions, or -1 to leave the shader as it is: when it
// points at them already, or when the mesh has none, or more than one set that could be meant, or when they follow the
// picture worse than what is read today (some far levels). Off by default (HD only).

static int misplacedReliefSet(StaticShader const &shader, ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplate const &mesh)
{
	SWG_KEPT(bool, on, ConfigFile::getKeyBool("NextGen/Materials", "reliefFromMeshLayout", false));
	StaticVertexBuffer const *const vb = mesh.getVertexBuffer();
	StaticIndexBuffer const *const ib = mesh.getIndexBuffer();
	uint8 present = 0;
	if (!vb || !shader.getTextureCoordinateSet(TAG_DOT3, present))
		return -1;

	int const sets = vb->getNumberOfTextureCoordinateSets();
	if (present < sets && vb->getTextureCoordinateSetDimension(present) >= 3)
		return -1;

	int found = -1;
	for (int i = 0; i < sets; ++i)
		if (vb->getTextureCoordinateSetDimension(i) == 4)
		{
			if (found >= 0)
				return -1;
			found = i;
		}

	// when the player switches, such a mesh is loaded again and its placed pieces are made again
	if (found >= 0)
		mesh.setReliefDependsOnSetting(on ? 2 : 1);
	if (!on)
		return -1;

	if (found >= 0 && present < sets && ib)
	{
		uint8 picture = 0;
		if (!shader.getTextureCoordinateSet(TAG_NRML, picture) && !shader.getTextureCoordinateSet(TAG_CNRM, picture))
			IGNORE_RETURN(shader.getTextureCoordinateSet(TAG_MAIN, picture));
		int const candidates[2] = { present, found };
		float fitting[2];
		if (picture < sets && vb->getTextureCoordinateSetDimension(picture) == 2 && measureReliefSets(*vb, *ib, picture, candidates, fitting) && fitting[1] < fitting[0])
			return -1;
	}
	return found;
}

// ======================================================================

class ShaderPrimitiveSet::LocalShaderPrimitive : public ShaderPrimitive
{
public:

	static void *operator new (size_t size);
	static void  operator delete (void* pointer);

	static void install();

public:

	LocalShaderPrimitive(const Appearance &owner, ShaderPrimitiveSet * pParent, const ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplate &shaderPrimitiveTemplate);
	virtual ~LocalShaderPrimitive();

	virtual float               alter(float time);
	virtual const Vector        getPosition_w() const;
	virtual float               getDepthSquaredSortKey() const;
	virtual int                 getVertexBufferSortKey() const;
	virtual const StaticShader &prepareToView() const;
	virtual void                prepareToDraw() const;
	virtual void                draw() const;
	virtual float               getRadius() const;

	virtual void                setCustomizationData(CustomizationData *customizationData);
	virtual void                addCustomizationVariables(CustomizationData &customizationData) const;

	const Shader*               getShader () const;
	const ShaderTemplate*       getShaderTemplate () const;
	ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplate const & getShaderPrimitiveTemplate() const;

	virtual void                getCostEstimate(int &numberOfVertices, int &numberOfTriangles, float &complexity) const;

	void                        setTexture(Tag tag, const Texture &texture);

	bool                        collide(Vector const & start_o, Vector const & end_o, CollideParameters const & collideParameters, CollisionInfo & result) const;
#ifdef __EMSCRIPTEN__
	Appearance const &          getOwner() const { return m_owner; }
#endif

private:

	static void remove();

private:

	static MemoryBlockManager *ms_memoryBlockManager;

private:

	const Appearance &                                                m_owner;
	const ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplate &  m_template;
	Shader const *                                                    m_constShader;
	Shader *                                                          m_modifiableShader;
	ShaderPrimitiveSet *                                              m_parent;
#ifdef _DEBUG
	mutable bool                                                      m_badDrawFlag;
#endif

private:
	
	// Disabled.
	LocalShaderPrimitive();
	LocalShaderPrimitive(const LocalShaderPrimitive &); //lint -esym(754, LocalShaderPrimitive::LocalShaderPrimitive) // (Info -- local structure member 'LocalShaderPrimitive::LocalShaderPrimitive' not referenced) // Defensive hiding.
	LocalShaderPrimitive &operator =(const LocalShaderPrimitive &);
};

// ======================================================================

MemoryBlockManager *ShaderPrimitiveSet::LocalShaderPrimitive::ms_memoryBlockManager;

// ======================================================================

void ShaderPrimitiveSet::LocalShaderPrimitive::install()
{
	DEBUG_FATAL(ms_memoryBlockManager, ("Already installed"));
	ms_memoryBlockManager = new MemoryBlockManager("ShaderPrimitiveSet::LocalShaderPrimitive::mbm", true, sizeof(LocalShaderPrimitive), 0, 0, 0);
	ExitChain::add(&remove, "ShaderPrimitiveSet::LocalShaderPrimitive::remove");
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::remove()
{
	DEBUG_FATAL(!ms_memoryBlockManager, ("Not installed"));
	delete ms_memoryBlockManager;
	ms_memoryBlockManager = NULL;
}

// ----------------------------------------------------------------------

void *ShaderPrimitiveSet::LocalShaderPrimitive::operator new (size_t size)
{
	DEBUG_FATAL (!ms_memoryBlockManager, ("ShaderPrimitiveSet::LocalShaderPrimitive is not installed"));

	// do not try to alloc a descendant class with this allocator
	UNREF (size);
	DEBUG_FATAL (size != sizeof (LocalShaderPrimitive), ("bad size"));

	return ms_memoryBlockManager->allocate ();
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::operator delete (void *pointer)
{
	DEBUG_FATAL (!ms_memoryBlockManager, ("ShaderPrimitiveSet::LocalShaderPrimitive is not installed"));
	ms_memoryBlockManager->free (pointer);
}

// ======================================================================

ShaderPrimitiveSet::LocalShaderPrimitive::LocalShaderPrimitive(const Appearance &owner, ShaderPrimitiveSet * parent, const ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplate &shaderPrimitiveTemplate)
: ShaderPrimitive(),
	m_owner(owner),
	m_template(shaderPrimitiveTemplate),
	m_constShader(m_template.fetchShader()),
	m_modifiableShader(NULL),
	m_parent(parent)
#ifdef _DEBUG
	,
	m_badDrawFlag(false)
#endif
{
	// hack to set dot3 texture coordinate set properly for old art
	StaticShader const *staticShader = dynamic_cast<StaticShader const *>(m_constShader);
	if (staticShader && staticShader->addedDot3Placeholder())
	{
		StaticShader *modifiableShader = staticShader->fetchModifiable();
		const StaticVertexBuffer *vb = m_template.getVertexBuffer();
		NOT_NULL(vb);
		const int numberOfTextureCoordinates = vb->getNumberOfTextureCoordinateSets();
		if ((numberOfTextureCoordinates == 1 || numberOfTextureCoordinates  > 2) && vb->getTextureCoordinateSetDimension(numberOfTextureCoordinates-1) >= 3)
			modifiableShader->setTextureCoordinateSet(TAG_DOT3, static_cast<uint8>(numberOfTextureCoordinates-1));

		m_modifiableShader = modifiableShader;
		m_constShader->release();
		m_constShader = m_modifiableShader;
	}

	// a customizable shader is our own copy already; one that switches between several has no static shader
	StaticShader const *const drawnShader = m_constShader->getStaticShader();
	int const reliefSet = drawnShader ? misplacedReliefSet(*drawnShader, m_template) : -1;
	if (reliefSet >= 0)
	{
		if (!m_modifiableShader && drawnShader == m_constShader)
		{
			// one repaired copy for every placed piece of this mesh, so that they can still be drawn together
			Shader const *const shared = m_template.fetchReliefShader(*drawnShader, TAG_DOT3, static_cast<uint8>(reliefSet));
			m_constShader->release();
			m_constShader = shared;
		}
		else
		{
			if (!m_modifiableShader)
			{
				m_modifiableShader = m_constShader->convertToModifiableShader();
				m_constShader = m_modifiableShader;
			}
			m_modifiableShader->getStaticShader()->setTextureCoordinateSet(TAG_DOT3, static_cast<uint8>(reliefSet));
		}
	}

	m_radius = shaderPrimitiveTemplate.getApproximateRadius();
}

// ----------------------------------------------------------------------

ShaderPrimitiveSet::LocalShaderPrimitive::~LocalShaderPrimitive()
{
	m_constShader->release(); //lint -esym(1540, LocalShaderPrimitive::m_constShader) // (Warning -- Pointer member 'LocalShaderPrimitive::m_constShader' neither freed nor zero'ed by destructor -- Effective C++ #6) // It's okay, this is reference counted. It is const so it can't be set to zero.
	m_modifiableShader = 0;
	m_parent = 0;
}

// ----------------------------------------------------------------------

float ShaderPrimitiveSet::LocalShaderPrimitive::alter(float elapsedTime)
{
	NOT_NULL(m_constShader);
	return m_constShader->alter(elapsedTime);
}

// ----------------------------------------------------------------------

const Vector ShaderPrimitiveSet::LocalShaderPrimitive::getPosition_w() const
{
	return m_owner.getTransform_w().getPosition_p();
}
	
//-------------------------------------------------------------------

float ShaderPrimitiveSet::LocalShaderPrimitive::getDepthSquaredSortKey() const
{
	return m_owner.getTransform_w().getPosition_p().magnitudeBetweenSquared(ShaderPrimitiveSorter::getCurrentCameraPosition());
}

// ----------------------------------------------------------------------

int ShaderPrimitiveSet::LocalShaderPrimitive::getVertexBufferSortKey() const
{
	return m_template.getVertexBufferSortKey();
}

// ----------------------------------------------------------------------

const StaticShader &ShaderPrimitiveSet::LocalShaderPrimitive::prepareToView() const
{
	return m_constShader->prepareToView();
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::prepareToDraw() const
{
	NP_PROFILER_AUTO_BLOCK_DEFINE("ShaderPrimitiveSet::LSP::prepareToDraw");

	Graphics::setObjectToWorldTransformAndScale(m_owner.getTransform_w(), m_owner.getScale());
	m_template.prepareToDraw(m_owner.getTransform_w());
}

// ----------------------------------------------------------------------
#ifdef __EMSCRIPTEN__
// For ShaderPrimitiveSorter: the mesh of a static mesh primitive, or 0 for any other kind of primitive. Two primitives
// with the same mesh differ only in their shader and in the transform and scale returned here.

void const *shaderPrimitiveSetGetMesh(ShaderPrimitive const &shaderPrimitive, Transform const *&transform, Vector const *&scale)
{
	if (typeid(shaderPrimitive) != typeid(ShaderPrimitiveSet::LocalShaderPrimitive))
		return 0;

	ShaderPrimitiveSet::LocalShaderPrimitive const &primitive = static_cast<ShaderPrimitiveSet::LocalShaderPrimitive const &>(shaderPrimitive);
	if (!primitive.getShaderPrimitiveTemplate().drawsStaticTriangles())
		return 0;

	transform = &primitive.getOwner().getTransform_w();
	scale = &primitive.getOwner().getScale();
	return &primitive.getShaderPrimitiveTemplate();
}

#endif

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::draw() const
{
	NP_PROFILER_AUTO_BLOCK_DEFINE("ShaderPrimitiveSet::LSP::draw");

#ifdef _DEBUG
	Graphics::setBadVertexBufferVertexShaderCombination(&m_badDrawFlag, m_owner.getAppearanceTemplate()->getName());
#endif

	m_template.draw();

#ifdef _DEBUG
	Graphics::setBadVertexBufferVertexShaderCombination(NULL, NULL);
#endif
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::setCustomizationData(CustomizationData *customizationData)
{
	if (m_constShader->obeysCustomizationData())
	{
		if (!m_modifiableShader)
		{
			m_modifiableShader = m_constShader->convertToModifiableShader();
			m_constShader = m_modifiableShader;
		}

		m_modifiableShader->setCustomizationData(customizationData);
	}
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::addCustomizationVariables(CustomizationData &customizationData) const
{
	m_constShader->addCustomizationVariables(customizationData);
}

// ----------------------------------------------------------------------

const Shader * ShaderPrimitiveSet::LocalShaderPrimitive::getShader () const
{
	return m_constShader;
}

// ----------------------------------------------------------------------

const ShaderTemplate* ShaderPrimitiveSet::LocalShaderPrimitive::getShaderTemplate () const
{
	NOT_NULL (m_constShader);
	return &m_constShader->getShaderTemplate ();
}

// ----------------------------------------------------------------------

ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplate const & ShaderPrimitiveSet::LocalShaderPrimitive::getShaderPrimitiveTemplate() const
{
	return m_template;
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::getCostEstimate(int &numberOfVertices, int &numberOfTriangles, float &complexity) const
{
	m_template.getCostEstimate(numberOfVertices, numberOfTriangles, complexity);
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::LocalShaderPrimitive::setTexture(const Tag tag, const Texture &texture)
{
	StaticShader const * const staticShader = m_constShader->getStaticShader();

	if (staticShader)
	{
		if (staticShader->hasTexture(tag))
		{
			if (!m_modifiableShader)
			{
				m_modifiableShader = m_constShader->convertToModifiableShader();
				m_constShader = m_modifiableShader;
			}

			m_modifiableShader->getStaticShader()->setTexture(tag, texture);
		}
		else
		{
#ifdef _DEBUG
			char tagString[5];
			ConvertTagToString(tag, tagString);
			DEBUG_WARNING(true, ("Texture tag %s not found for shader %s", tagString, staticShader->getShaderTemplate().getName().getString ()));
#endif
		}
	}
}

// ----------------------------------------------------------------------

bool ShaderPrimitiveSet::LocalShaderPrimitive::collide(Vector const & start_o, Vector const & end_o, CollideParameters const & collideParameters, CollisionInfo & result) const
{
	return m_template.collide(start_o, end_o, collideParameters, result);
}

//----------------------------------------------------------------------

float ShaderPrimitiveSet::LocalShaderPrimitive::getRadius() const
{
	return m_radius * m_owner.getScale().x;
}

// ======================================================================

void ShaderPrimitiveSet::install()
{
	LocalShaderPrimitive::install();
}

// ======================================================================

ShaderPrimitiveSet::ShaderPrimitiveSet(const Appearance &owner, const ShaderPrimitiveSetTemplate &shaderPrimitiveSetTemplate) :
	m_primitives(new Primitives),
	m_localCameraPos()
{
	m_primitives->reserve(shaderPrimitiveSetTemplate.m_localShaderPrimitiveTemplateList->size());

	const ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplateList::iterator end = shaderPrimitiveSetTemplate.m_localShaderPrimitiveTemplateList->end();
	for (ShaderPrimitiveSetTemplate::LocalShaderPrimitiveTemplateList::iterator i = shaderPrimitiveSetTemplate.m_localShaderPrimitiveTemplateList->begin(); i != end; ++i)
		m_primitives->push_back(new LocalShaderPrimitive(owner, this, **i));
}

// ----------------------------------------------------------------------

ShaderPrimitiveSet::~ShaderPrimitiveSet()
{
	std::for_each(m_primitives->begin(), m_primitives->end(), PointerDeleter());
	delete m_primitives;
}

// ----------------------------------------------------------------------

float ShaderPrimitiveSet::alter(float elapsedTime)
{
	float alterResult = AlterResult::cms_kill;

	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
	{
		float const primitiveAlterResult = (*i)->alter(elapsedTime);
		alterResult = std::min(primitiveAlterResult, alterResult);
	}

	return alterResult;
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::add()
{
	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
		ShaderPrimitiveSorter::add(**i);
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::addWithAlphaFadeOpacity(bool const opaqueEnabled, float const opaqueAlpha, bool const alphaEnabled, float const alphaAlpha)
{
	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
		ShaderPrimitiveSorter::addWithAlphaFadeOpacity(**i, opaqueEnabled, opaqueAlpha, alphaEnabled, alphaAlpha);
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::setCustomizationData(CustomizationData *customizationData)
{
	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
	{
		NOT_NULL(*i);
		(*i)->setCustomizationData(customizationData);
	}
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::addCustomizationVariables(CustomizationData &customizationData)
{
	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
	{
		NOT_NULL(*i);
		(*i)->addCustomizationVariables(customizationData);
	}
}

// ----------------------------------------------------------------------

int ShaderPrimitiveSet::getNumberOfShaders () const
{
	NOT_NULL (m_primitives);
	return static_cast<int> (m_primitives->size ());
}

// ----------------------------------------------------------------------

const Shader* ShaderPrimitiveSet::getShader (int shaderIndex) const
{
	NOT_NULL (m_primitives);
	VALIDATE_RANGE_INCLUSIVE_EXCLUSIVE (0, shaderIndex, getNumberOfShaders ());

	return (*m_primitives) [static_cast<uint> (shaderIndex)]->getShader ();
}

// ----------------------------------------------------------------------

const ShaderTemplate* ShaderPrimitiveSet::getShaderTemplate (int shaderIndex) const
{
	NOT_NULL (m_primitives);
	VALIDATE_RANGE_INCLUSIVE_EXCLUSIVE (0, shaderIndex, getNumberOfShaders ());

	return (*m_primitives) [static_cast<uint> (shaderIndex)]->getShaderTemplate ();
}

// ----------------------------------------------------------------------

const StaticVertexBuffer* ShaderPrimitiveSet::getVertexBuffer (int shaderIndex) const
{
	NOT_NULL (m_primitives);
	VALIDATE_RANGE_INCLUSIVE_EXCLUSIVE (0, shaderIndex, getNumberOfShaders ());

	LocalShaderPrimitive const * const localShaderprimitive = (*m_primitives)[static_cast<size_t>(shaderIndex)];
	return localShaderprimitive->getShaderPrimitiveTemplate().getVertexBuffer();
}

// ----------------------------------------------------------------------

const StaticIndexBuffer* ShaderPrimitiveSet::getIndexBuffer (int shaderIndex) const
{
	NOT_NULL (m_primitives);
	VALIDATE_RANGE_INCLUSIVE_EXCLUSIVE (0, shaderIndex, getNumberOfShaders ());

	LocalShaderPrimitive const * const localShaderprimitive = (*m_primitives)[static_cast<size_t>(shaderIndex)];
	return localShaderprimitive->getShaderPrimitiveTemplate().getIndexBuffer();
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::getCostEstimate(int &numberOfVertices, int &numberOfTriangles, float &complexity) const
{
	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
		(*i)->getCostEstimate(numberOfVertices, numberOfTriangles, complexity);
}

// ----------------------------------------------------------------------

void ShaderPrimitiveSet::setTexture(const Tag tag, const Texture &texture)
{
	const Primitives::iterator end = m_primitives->end();
	for (Primitives::iterator i = m_primitives->begin(); i != end; ++i)
		(*i)->setTexture(tag, texture);
}

// ----------------------------------------------------------------------

bool ShaderPrimitiveSet::collide(Vector const & start_o, Vector const & end_o, CollideParameters const & collideParameters, CollisionInfo & result) const
{
	bool collided = false;

	result.setPoint(end_o);

	Primitives::iterator const end = m_primitives->end();
	for (Primitives::iterator iter = m_primitives->begin(); iter != end; ++iter)
		if ((*iter)->collide(start_o, result.getPoint (), collideParameters, result))
			collided = true;
		
	return collided;
}

// ======================================================================
