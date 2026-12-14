# Master development roadmap

The specification below is the user's, saved word for word on 2026-11-29. Progress is recorded in the table; the text under it is not edited.

| Phase | Status |
|---|---|
| 1 | done |
| 2.2 | frozen baseline |
| 3 | done |
| 4 | done: docs/PHASE4_REPORT.md |
| 5 | done: docs/PHASE5_REPORT.md |
| 6 | done: docs/PHASE6_REPORT.md |
| 7 | done: docs/PHASE7_8_REPORT.md |
| 8 | done: docs/PHASE7_8_REPORT.md |
| 9 | done: docs/PHASE9_REPORT.md |
| 10 | built and tested against a stand-in; blocked on developer registrations (docs/CONNECTIONS.md) |
| 11 | done: docs/PHASE10_11_REPORT.md |
| 12 | done: development build, documentation, known issues (docs/KNOWN_ISSUES.md), voice fix (docs/VOICE_REPORT.md) |

---

```text
MASTER DEVELOPMENT ROADMAP — KANNAMMA PLATFORM

Save this specification permanently in:
docs/MASTER_DEVELOPMENT_ROADMAP.md

CURRENT STATUS:
Phase 1: Completed
Phase 2.2: Frozen development baseline
Phase 3: Completed

Proceed with Phases 4–12.

Do not reopen completed avatar development phases.

==================================================
PHASE 4 — FIVE IMMERSIVE 3D THEMES
==================================================

Build five visually distinct, interactive 3D worlds.

1. REBEL
   - Black and crimson palette
   - Modern urban loft
   - Exposed brick walls
   - Neon lighting
   - Dark furniture
   - Bold, energetic atmosphere

2. NOIR
   - Black, charcoal and silver palette
   - Luxury apartment
   - Large windows with nighttime city skyline
   - Sophisticated furniture
   - Elegant ambient lighting

3. MUSE
   - Beige, brown and earthy neutral palette
   - Creative studio
   - Bookshelves, artwork and wooden furniture
   - Natural sunlight
   - Old-money aesthetic

4. BLOOM
   - Lavender, cream and green palette
   - Cozy bedroom
   - Plants, desk, curtains and comfortable furniture
   - Warm lighting
   - Original Kannamma aesthetic

5. DREAM
   - Ivory, blush and pastel palette
   - Dreamy bedroom or lounge
   - Soft furniture
   - Atmospheric lighting
   - Subtle floating decorative effects

REQUIREMENTS:

Each theme must change:
- Actual 3D environment
- Furniture and decorative objects
- Lighting
- Materials
- Interface colors
- Notification cards
- Background atmosphere
- Available wardrobe

Do not simply change the background color.

The companion should be able to:
- Stand naturally inside the room
- Walk between designated locations
- Wave
- Dance
- React to the user
- Idle naturally

Use existing compatible animations.

Do not fake sitting animations if none exist.

Support masculine and feminine avatars in all themes.

Provide camera orbit and zoom controls.
Provide theme preview and live switching.
Persist the selected theme.
Preserve facial identity when switching themes.

Load only the active environment.
Dispose of unused 3D resources.

==================================================
PHASE 5 — THEME-BASED WARDROBE
==================================================

Create actual interchangeable 3D garments.

FEMININE WARDROBE:

Rebel:
- Leather jacket
- Dark fitted top
- Cargo pants
- Boots

Noir:
- Elegant black dress
- Tailored trousers
- Sophisticated blouse
- Silver accessories

Muse:
- Neutral cardigan
- Pleated skirt
- Tailored trousers
- Loafers

Bloom:
- Lavender crochet cardigan
- Crop top
- Black skirt
- Floral stockings
- Platform loafers

Dream:
- Pastel dress
- Soft knitwear
- Comfortable shoes
- Delicate accessories

MASCULINE WARDROBE:

Rebel:
- Leather jacket
- Dark T-shirt
- Cargo trousers
- Boots

Noir:
- Black fitted shirt
- Tailored trousers
- Blazer
- Dress shoes

Muse:
- Neutral knitwear
- Linen shirt
- Tailored trousers
- Loafers

Bloom:
- Pastel cardigan
- Relaxed shirt
- Casual trousers
- Sneakers

Dream:
- Cream sweater
- Soft pastel shirt
- Relaxed trousers
- Comfortable shoes

Wardrobe functionality:
- Change individual garments
- Preview complete outfits
- Customize supported colors
- Save favorite outfits
- Restore theme defaults
- Persist wardrobe selections

Garments must be compatible with the avatar rig.

Do not create clothing options that are only
text labels without corresponding visual assets.

Test clipping and animation compatibility.

==================================================
PHASE 6 — AUTHENTICATION AND USER PROFILES
==================================================

Build a polished onboarding experience.

FLOW:

Welcome
-> Sign up or login
-> Upload photograph
-> Choose masculine or feminine base
-> Generate avatar
-> Customize appearance
-> Choose theme
-> Choose wardrobe
-> Name companion
-> Choose voice
-> Choose personality
-> Enter personal world

Implement:
- Registration
- Login
- Logout
- Secure password hashing
- Session management
- Profile editing
- Account settings
- Persistent avatar configuration
- Persistent theme and wardrobe
- Privacy settings
- Local data deletion

Use a functional local development backend.

Prepare interfaces for future cloud deployment.

Do not claim production-ready cloud authentication
unless it is actually implemented and secured.

Each user's data must remain isolated.

==================================================
PHASE 7 — DASHBOARD AND REMINDERS
==================================================

Build a complete productivity dashboard.

Include:
- Today's date and greeting
- Daily schedule
- Upcoming meetings
- Tasks
- Reminders
- Important emails
- Focus timer
- Daily briefing
- Companion status
- Quick actions

Reminder functionality:
- Create
- Edit
- Delete
- Complete
- Snooze
- Reschedule
- Dismiss
- Recurring reminders
- Reminder history

Natural-language examples:

"Remind me to call my mother at 7 PM."

"Remind me about my presentation tomorrow."

"Remind me to drink water every two hours."

Support dates, times, time zones and recurrence.

If a reminder is ambiguous, request clarification.

Persist reminders across application restarts.

Create context-specific notification actions:

Meeting:
Join / Snooze / Dismiss

Task:
Complete / Snooze / Reschedule

Water reminder:
Done / Skip

Email:
Open / Remind later / Dismiss

Dismissing a reminder must not automatically
mark its associated task as completed.

==================================================
PHASE 8 — INTELLIGENT INTERRUPTIONS
==================================================

The companion must assist without irritating
or distracting the user.

Implement one centralized interruption engine.

LEVEL 0:
Silent dashboard update.

LEVEL 1:
Subtle notification.

LEVEL 2:
Animated companion appearance.

LEVEL 3:
User-authorized urgent notification.

Consider:
- Fullscreen applications
- Focus mode
- Quiet hours
- Active meetings
- User activity
- Notification priority
- Previous dismissal
- Notification cooldown
- User preferences

Default behavior:
- Maximum two unsolicited companion appearances
  per hour.
- Thirty-minute routine interruption cooldown.
- Meeting reminder five minutes before start.
- No repetitive alerts after dismissal.
- No random interruptions during focus sessions.
- User can summon companion at any time.

Create transparent desktop companion mode.

Requirements:
- Transparent background
- Appropriate always-on-top behavior
- Click-through transparent areas
- Draggable companion
- Tray controls
- Hide and summon
- Configurable size and position
- Optional voice notifications
- Screen-sharing privacy controls

Do not allow an invisible overlay to block
interaction with other applications.

==================================================
PHASE 9 — REACTIONS AND CONVERSATIONS
==================================================

Connect the companion's intelligence to its
3D character and animation system.

Support:
- Text conversation
- Voice input
- Voice output
- Listening state
- Thinking state
- Speaking state
- Natural blinking
- Facial reactions
- Lip synchronization
- Greeting animations
- Celebration animations
- Walking away

Create a central reaction engine.

Event examples:

User opens application:
Gentle greeting and wave.

User completes routine task:
Subtle smile.

User completes major milestone:
Celebration or short dance.

Meeting approaching:
Brief reminder and Join button.

User dismisses notification:
Companion acknowledges and leaves.

User begins focus session:
Companion becomes quiet.

User speaks:
Listening animation.

Companion responds:
Speaking animation with lip synchronization.

Avoid excessive animation for minor events.

Personality settings:
- Gentle
- Cheerful
- Professional
- Playful
- Calm
- Motivational

Allow configurable:
- Companion name
- Voice
- Speaking frequency
- Conversation style
- Animation intensity

Reuse compatible existing Kannamma intelligence
and animation components without modifying
the original project.

==================================================
PHASE 10 — EMAIL AND CALENDAR INTEGRATIONS
==================================================

Support official integrations with:

- Gmail
- Outlook
- Google Calendar
- Microsoft Calendar

Use OAuth and appropriate permission scopes.

Features:
- Read upcoming meetings
- Summarize important emails
- Identify actionable messages
- Suggest follow-up reminders
- Display meeting links
- Meeting notifications
- Daily briefing
- Account connection status
- Disconnect accounts

Never send emails or modify calendar events
without explicit user authorization.

Protect credentials and access tokens.

Do not store secrets in source code.

Do not fake connected accounts or live data.

If OAuth credentials or provider approval are
unavailable, implement the integration interface,
document the blocker and continue development.

==================================================
PHASE 11 — CAMERA AND GESTURE INTELLIGENCE
==================================================

Implement optional camera-based interaction.

Features:
- Presence detection
- Hand gesture recognition
- Wave to summon companion
- Configurable dismissal gesture
- User-initiated visual interaction

Requirements:
- Camera disabled by default
- Explicit permission
- Visible camera activity indicator
- Local processing wherever practical
- Immediate camera disable control
- No continuous recording
- No storage of footage by default
- No emotion inference from facial appearance

Avoid accidental gesture activation.

Add confidence thresholds and cooldowns.

Camera functionality must not be required
for normal application operation.

==================================================
PHASE 12 — INTEGRATION AND RELEASE TESTING
==================================================

Test the complete application end to end.

Verify:
- Registration and login
- Profile isolation
- Avatar onboarding
- Masculine and feminine customization
- All five 3D themes
- Wardrobe switching
- Avatar identity persistence
- Desktop companion mode
- Reminder creation and delivery
- Recurring reminders
- Focus mode
- Interruption rules
- Text conversation
- Voice interaction
- Lip synchronization
- Companion reactions
- Email and calendar integration
- Camera permissions
- Gesture recognition
- Application restart
- Single-instance behavior
- Memory management
- Error handling

Create:
- Windows development build
- Installation instructions
- User guide
- Architecture documentation
- Known issues report
- Production deployment requirements
- Third-party asset licensing inventory

Clearly distinguish working functionality,
development placeholders and blocked features.

==================================================
FUTURE PHASES — DO NOT IMPLEMENT YET
==================================================

PHASE 13:
Independent photo-to-3D generation.

PHASE 14:
Automatic GLB-to-companion conversion.

Future architecture:

Photograph
-> Personalized 3D model
-> Internal GLB storage
-> Avatar compatibility engine
-> Rigging and expression adaptation
-> Kannamma companion engine

Reserve modular interfaces for:
- GLB import
- GLB export
- Internal asset storage
- Skeleton retargeting
- Facial expression adaptation
- Collision configuration

Do not allow the current application architecture
to depend on one specific avatar mesh.

==================================================
GLOBAL DEVELOPMENT RULES
==================================================

Work only inside Kannamma_platform.

Never modify the original Kannama_agent.

Preserve Phase 2.2 and Phase 3 checkpoints.

Hardware:
8 GB RAM development laptop.

Performance:
- Target approximately 60 FPS.
- Lazy-load heavy environments.
- Unload inactive environments.
- Dispose of unused GPU resources.
- Avoid memory leaks.
- Avoid unnecessarily expensive rendering.

Development:
- No paid APIs without approval.
- No expensive model training.
- Use original or appropriately licensed assets.
- Save checkpoints after every phase.
- Run automated and visual tests.
- Update the roadmap after every phase.
- Document remaining defects.
- Never fabricate test results.

Continue through Phases 4–12 sequentially.

Do not stop for minor design decisions.

Stop for destructive changes, paid services,
major architectural blockers or decisions
that require user authorization.

If an optional integration is blocked,
continue with independent features.

START PHASE 4 NOW.
```
