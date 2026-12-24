//===================================================================
//
// ClientDynamicRadialFloraManager.h
// asommers
//
// copyright 2001, sony online entertainment
//
//===================================================================

#ifndef INCLUDED_ClientDynamicRadialFloraManager_H
#define INCLUDED_ClientDynamicRadialFloraManager_H

//===================================================================

#include "sharedFile/FileEdition.h"
#include "clientTerrain/ClientProceduralTerrainAppearance.h"
#include "clientTerrain/ClientRadialFloraManager.h"
#include "sharedMath/PackedRgb.h"

//===================================================================

class ClientDynamicRadialFloraManager : public ClientRadialFloraManager
{
	typedef bool (ClientProceduralTerrainAppearance:: *FindFloraFunction)(float positionX, float positionZ, ClientProceduralTerrainAppearance::DynamicFloraData& data, bool& floraAllowed) const;

public:

	class FloraRenderBucket;

public:

	static void install ();
	static void remove ();

public:

	ClientDynamicRadialFloraManager (const ClientProceduralTerrainAppearance& terrainAppearance, const bool& enabled, float minimumRadius, float const & maximumRadius, FindFloraFunction findFloraFunction, bool applyColor);
	virtual ~ClientDynamicRadialFloraManager (void);

	virtual void alter(float elapsedTime);
	virtual void draw () const;

	// New plants of one more kind in this edition. False: every kind has it.
	bool changeEditionNext (FileEdition::Type edition);

private:

	class DynamicRadialNode;

private:

	typedef std::vector<FloraRenderBucket*>      FloraRenderBucketList;

	class FloraBucket
	{
	public:

		FloraBucket(float i_ringDistance) : m_ringDistance(i_ringDistance) {}

		float                             m_ringDistance;
		mutable FloraRenderBucketList     m_belowWaterFloraRenderBucketList;
		mutable FloraRenderBucketList     m_aboveWaterFloraRenderBucketList;
	};

	typedef std::vector<FloraBucket> FloraBucketList;

private:

	virtual void        maximumDistanceChanged ();

	void                freeBuckets();
	static void         freeFloraRenderBuckets(FloraRenderBucketList &i_list);

	void                clearBuckets() const;
	static void         clearFloraRenderBuckets(FloraRenderBucketList &i_list);

	void                drawBuckets() const;
	static void         drawFloraRenderBuckets(FloraRenderBucketList &i_list);

	void                internalInitialize ();
	virtual RadialNode* createRadialNode (const Vector& position) const;
	virtual bool        createFlora (float positionX, float positionZ, RadialNode* radialNode, bool& floraAllowed) const;
	void                addToBucket (const Vector& position, float depth, const DynamicRadialNode* const dynamicRadialNode);

private:

	ClientDynamicRadialFloraManager (void);
	ClientDynamicRadialFloraManager (const ClientDynamicRadialFloraManager&);
	ClientDynamicRadialFloraManager& operator= (const ClientDynamicRadialFloraManager&);

private:

#ifdef _DEBUG
	static bool ms_noDraw;
	static bool ms_reportDynamicFlora;
#endif

private:

	double                     m_floraSwayAngle;
	FloraBucketList            m_floraBucketList;
	FindFloraFunction          m_findFloraFunction;
	const bool                 m_applyColor;

	// Materials of the planet's grass kinds, fetched on arrival, one per frame.
	struct AheadShader
	{
		const Shader*     shader;
		char const *      name;     // of the terrain's radial group
		FileEdition::Type edition;
		AheadShader (const Shader* s, char const * n, FileEdition::Type e) : shader (s), name (n), edition (e) {}
	};
	std::vector<AheadShader>   m_aheadShaders;
	int                        m_aheadFamily;
	int                        m_aheadChild;
	void                       fetchNextKindAhead();

private:

	friend class FloraRenderBucket;
	friend class DynamicRadialNode;
};

//===================================================================

#endif
