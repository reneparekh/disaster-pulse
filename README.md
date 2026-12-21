<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Disaster Pulse

Disaster Pulse is a Vite/React disaster-monitoring app with live hazard feeds, a GIS map, location-based risk summaries, forecasts, analytics, evacuation planning, and a disaster assistant that supports Gemini, OpenAI, and Claude.

## Safety features

- **My Safety Zones:** Save home, work, school, and other coordinates locally; view nearby reported incidents.
- **Family Safety Check:** Record household statuses and share a check-in through the device share sheet or clipboard. Statuses are stored on this device and are not synchronized between family members.
- **Offline mode:** The service worker caches the app shell; the latest incident snapshot is stored locally for viewing without a connection. Offline information can be stale and is not a substitute for official emergency alerts.
- **GIS and research analytics:** Existing geospatial tools and historical analytics remain available.
- **Agency monitoring:** A read-only view of public feed data. It is not authenticated and must not be used as a government command system.
- **Multilingual AI assistant:** AI responses can be requested in English, Spanish, French, Hindi, or Arabic. This does not translate the full interface or official alerts.

## Run locally

**Prerequisites:** Node.js


1. Install dependencies: `npm install`
2. Set `GEMINI_API_KEY` in `.env.local` for Gemini, Maps grounding, and audio transcription. Add `OPENAI_API_KEY` and/or `ANTHROPIC_API_KEY` to enable those chat providers.
3. Run the app: `npm run dev`
