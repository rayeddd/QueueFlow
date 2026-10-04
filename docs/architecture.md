# QueueFlow — Architecture

## 1. Architecture Overview

QueueFlow uses a Next.js-centered full-stack architecture.

Next.js is responsible for the user interface and the majority of server-side application logic.

Firebase provides authentication, realtime data, and cloud storage.

TensorFlow.js provides client-side machine learning for wait-time prediction.

The architecture intentionally avoids a separate general-purpose backend because it would add unnecessary complexity for the current project.

---

## 2. High-Level Architecture

```text
                         QueueFlow
                            |
                    Next.js / React
                            |
          ┌─────────────────┼─────────────────┐
          |                 |                 |
       UI Layer        Server-Side       TensorFlow.js
                         Logic           Client Inference
          |                 |                 |
          |          ┌──────┴──────┐          |
          |          |             |          |
          |         tRPC       REST APIs      |
          |          |             |          |
          └──────────┴─────────────┴──────────┘
                            |
                         Firebase
                  ┌─────────┼─────────┐
                  |         |         |
              Firestore    Auth    Storage
                  |
             Realtime Data
3. Frontend
Technology
Next.js
React
TypeScript
Tailwind CSS
Framer Motion
React Datepicker

Next.js provides the primary application framework.

The application will use reusable React components and feature-based organization.

Frontend Responsibilities

The frontend is responsible for:

Event discovery
Map-based discovery
Event details
Queue joining
Appointment booking
Digital tickets
Host dashboard
Dynamic intake forms
Comments
Likes/dislikes
Ratings
Notifications
Authentication UI
AI chatbot interface
Queue wait-time display
Responsive mobile/web interface
4. Server-Side Application Logic

Next.js server-side functionality will handle operations that should not be executed directly in the client.

Examples include:

Protected application operations
Server-side validation
AI API calls
Sensitive API credentials
Business logic requiring trusted execution
REST endpoints
tRPC procedures

External API keys must never be exposed to the client.

5. Firebase

Firebase is the primary backend data platform.

5.1 Firestore

Firestore stores application data and provides realtime listeners.

Realtime functionality includes:

Queue state
Ticket status
Comments
Event announcements
Like/dislike counts
Other live event information
5.2 Firebase Authentication

Firebase Authentication handles:

Registration
Login
Logout
Email verification
Phone OTP verification
Authentication state

QueueFlow does not use a permanent global organizer/attendee role.

Every authenticated user may host or attend events.

Hosting authorization is determined per event.

5.3 Firebase Storage

Firebase Storage stores uploaded media.

Examples:

Event cover photos
Other permitted user/application images

Firestore stores the relevant metadata or URL references.

6. API Architecture

QueueFlow uses two API approaches.

6.1 tRPC

tRPC satisfies the modern API-layer requirement.

It provides type-safe communication between the Next.js client and server-side application logic.

tRPC will be used for operations where type-safe internal application communication is beneficial.

6.2 REST APIs

Next.js Route Handlers will provide RESTful endpoints.

REST endpoints may be used for:

External integrations
Explicit API requirements
Webhook-style operations
Public or externally consumable endpoints
Operations where REST is more appropriate
7. Machine Learning
Technology

TensorFlow.js

QueueFlow uses machine learning to estimate waiting times.

The model will consider information such as:

Number of people waiting
Number of people being served
Historical service time
Current service rate
Time-related patterns
Other available queue information
7.1 On-Device Inference

TensorFlow.js will perform model inference on the client/device where feasible.

The intended flow is:

Queue Data
    |
    v
Feature Preparation
    |
    v
TensorFlow.js Model
    |
    v
Predicted Wait Time
    |
    v
Queue UI

This avoids requiring every prediction to be sent to a remote ML server.

7.2 Model Organization

ML-related code will be organized under:

ml/
├── models/
├── training/
├── inference/
└── README.md

The exact model architecture will be determined during implementation and testing.

8. Generative AI

QueueFlow includes an AI chatbot.

The chatbot can answer questions about:

Current queue status
Estimated waiting time
Event information
Appointment information
Other QueueFlow-related information

The AI provider may be:

OpenAI
Google Gemini

API calls will be performed through trusted server-side code where credentials are required.

The client must never contain a private AI API key.

9. Authentication and Authorization

Authentication is handled by Firebase Authentication.

Authorization is primarily event-based.

For example:

Current User ID
       |
       v
Event.host_user_id
       |
       ├── Match → Host permissions
       |
       └── No match → Attendee permissions

There is intentionally no permanent global role field such as:

role = host
role = attendee

because the same person may host one event and attend another.

10. Queue Architecture

For sequential queues, tickets are stored in Firestore.

The general flow is:

Attendee
   |
   v
Join Queue
   |
   v
Ticket Created
   |
   v
Waiting
   |
   v
Next in Line
   |
   v
Called
   |
   v
Completed

Ticket cancellation and no-show handling must update the queue state appropriately.

11. Appointment Architecture

Appointment events use predefined availability.

The flow is:

Host
 |
 v
Configure Availability
 |
 v
Available Dates / Slots
 |
 v
Attendee Selects Slot
 |
 v
Booking Created
 |
 v
Appointment Confirmed

Unavailable slots must not be selectable.

12. Realtime Architecture

Firestore realtime listeners are used where users need live updates.

Examples:

Host calls next
       |
       v
Firestore updated
       |
       v
Realtime listener
       |
       ├── Attendee UI updates
       |
       └── Host UI updates

The same principle applies to:

Comments
Announcements
Reactions
Ticket state
Queue length

No manual page refresh should be required.

13. No-Install Web Joining

QueueFlow provides a web-based joining flow.

Example:

queueflow.app/join/event123

The attendee can join without installing the application.

The no-install experience uses the same:

Firebase backend
Firestore data
Queue logic
Event data
Validation rules

as the installed application.

14. Mobile Application

The Next.js application will be packaged using Capacitor for mobile deployment.

The architecture therefore supports:

                Next.js Application
                       |
             ┌─────────┴─────────┐
             |                   |
        Web Browser          Capacitor
                                 |
                         Android / iOS

The no-install attendee experience remains available through the web.

15. Data Flow
Queue Joining
User
 |
 v
Next.js UI
 |
 v
Validation
 |
 v
Firestore
 |
 v
Ticket Created
 |
 v
Realtime Listener
 |
 v
Queue UI Updated
Wait-Time Prediction
Firestore Queue Data
        |
        v
Client Feature Preparation
        |
        v
TensorFlow.js
        |
        v
Wait-Time Prediction
        |
        v
User Interface
AI Chatbot
User
 |
 v
Next.js Chat UI
 |
 v
Server-Side Next.js Logic
 |
 v
OpenAI / Gemini
 |
 v
AI Response
 |
 v
User
16. Security Principles

The application must follow these principles:

Never expose private API keys in client code.
Validate user input on the server where appropriate.
Enforce event-host authorization.
Protect private user information.
Use Firebase Authentication for identity.
Configure Firestore security rules carefully.
Restrict Firebase Storage access appropriately.
Do not trust client-provided authorization information.
Avoid storing unnecessary sensitive information.
17. Project Structure

The planned repository structure is:

QueueFlow/
├── app/
├── components/
├── features/
├── hooks/
├── lib/
├── services/
├── ml/
│   ├── models/
│   ├── training/
│   ├── inference/
│   └── README.md
├── ai/
├── database/
│   ├── schema/
│   ├── seeds/
│   └── erd/
├── reports/
├── docs/
├── tests/
├── public/
├── .github/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── package.json
└── README.md
18. Deployment Architecture

The initial application will be designed for deployment using a modern CI/CD workflow.

GitHub Actions will be used for automated tasks such as:

Linting
Type checking
Testing
Build verification

Docker may be used for reproducible development and deployment where appropriate.

The exact production hosting provider will be selected later.

19. Architectural Constraints

The following decisions are intentional:

No separate general-purpose FastAPI backend

FastAPI is not part of the current core architecture.

A separate Python backend would duplicate functionality already available through Next.js and Firebase.

If future requirements make Python necessary, it can be introduced as a separate service without redesigning the entire application.

Firebase remains the realtime data layer

Firestore is responsible for realtime application state.

TensorFlow.js handles client-side ML

The wait prediction model is intended to run on-device rather than requiring a remote inference server.

Event-level authorization

Users are not assigned permanent host/attendee roles.

Shared application logic

The installed application and no-install web flow use the same underlying QueueFlow backend and data model.

20. Architecture Status

Status: Initial Architecture Defined

Confirmed:

Next.js-centered full-stack architecture
Firebase Firestore
Firebase Authentication
Firebase Storage
tRPC
Next.js Route Handlers
TensorFlow.js
OpenAI/Gemini integration
Capacitor
Tailwind CSS
Framer Motion
Google Maps

Pending:

Final database/Firestore data model
Final ERD
Exact TensorFlow.js model architecture
Crystal Reports implementation
Production hosting provider
Final notification implementation
