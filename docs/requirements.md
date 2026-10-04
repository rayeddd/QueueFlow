# QueueFlow — Requirements

## Project Overview

**Project:** QueueFlow

**Tagline:** Find it. Book it. Skip the wait.

QueueFlow is a general-purpose queueing and appointment platform that allows anyone to discover, join, host, and manage queues or appointment schedules remotely.

The platform supports both installed-app users and attendees who join through a web link without installing the application.

---

# Functional Requirements

## REQ-01 — ERD

The project must include a complete Entity Relationship Diagram (ERD) representing the application's logical data model.

The ERD will be created using Draw.io and exported as a scalable PDF.

Location:

`database/erd/`

---

## REQ-02 — Real-Time Comments

Users must be able to post comments on events.

Comments must be stored in the application's database and appear for other users in real time without requiring a page refresh or reload.

Technology:

* Firebase Firestore
* Firestore real-time listeners

---

## REQ-03 — Like/Dislike

Users must be able to like or dislike event announcements.

The displayed like/dislike counts must update in real time without refreshing the page.

Technology:

* Firebase Firestore
* Real-time listeners

---

## REQ-04 — Real-Time Username Verification

Username availability must be checked against the application's own database in real time.

The user should receive feedback while entering a username without requiring a page reload.

Technology:

* Firebase Authentication
* Firestore

---

## REQ-05 — Email and Phone Verification

The application must support verification of user email addresses and phone numbers.

Technology:

* Firebase Authentication
* Email verification
* Phone OTP verification

---

## REQ-06 — Multiple Text Boxes and Dropdown Lists

The application must support dynamically configurable intake forms.

Hosts can create custom fields for an event, including:

* Text fields
* Dropdown fields
* Required fields
* Optional fields

Attendees complete these fields when joining a queue or booking an appointment.

---

## REQ-07 — Interactive Rating

Users must be able to rate completed events using a 1–5 star rating system.

Users may also provide written feedback.

Ratings and feedback must be stored and displayed within the application.

---

## REQ-08 — Pagination

Large collections of data must support pagination.

Pagination will be used where appropriate, including:

* Event history
* Ticket history
* Comments
* Other potentially large datasets

---

## REQ-09 — External Audio/Video Playback

Event pages must support externally sourced media.

YouTube videos may be embedded directly into event details.

---

## REQ-10 — Google Maps

The application must integrate Google Maps.

Maps will be used for:

* Event locations
* Event discovery
* Location selection
* Directions/location visualization

---

## REQ-11 — Authentication Session

The application must provide authenticated login and logout functionality.

Firebase Authentication will manage authentication sessions and authenticated user state.

---

## REQ-12 — On-Device Machine Learning

The application must use TensorFlow Lite or an equivalent technology for real-time prediction.

QueueFlow will use machine learning to estimate waiting times based on queue and service information.

**TensorFlow.js** will be used as the on-device ML technology.

The wait-time prediction model will run client-side where appropriate, allowing inference to take place on the user's device rather than requiring every prediction to be sent to a remote ML server.

---

## REQ-13 — Image/File Upload and Cloud Storage

Users must be able to upload images where required.

Examples include:

* Event cover photos
* Other permitted application media

Uploaded files must be stored using cloud storage and displayed within the application.

Technology:

* Firebase Storage

---

## REQ-14 — Datepicker

Appointment booking must provide an interactive datepicker.

Users must be able to select available dates and appointment times.

Unavailable dates or slots should be visually disabled where applicable.

Technology:

* React Datepicker

---

## REQ-15 — Animations

The application must include interface animations.

Technology:

* Framer Motion

Animations will be used for appropriate transitions, state changes, and interface interactions.

---

## REQ-16 — CSS Framework

The application must use a modern CSS framework.

Technology:

* Tailwind CSS

---

## REQ-17 — Modern Development Workflow

The project must use modern source-control and development workflow tools.

Technology:

* Git
* GitHub
* GitHub Actions

Git will be used for version control and collaboration.

---

## REQ-18 — GraphQL or Modern API Layer

The project must include a modern API layer.

Technology:

* tRPC
* Next.js integration

tRPC will provide type-safe communication between the frontend and server-side application logic.

---

## REQ-19 — RESTful API

The project must provide RESTful APIs.

Technology:

* Next.js Route Handlers

REST endpoints will be implemented where an explicit REST interface is useful or required.

---

## REQ-20 — Crystal Reports

The project must satisfy the course requirement for Crystal Reports.

**Status: BLOCKED / PENDING INSTRUCTOR CLARIFICATION**

The exact expected implementation and integration method will be confirmed with the instructor before development.

No unnecessary implementation will be created until the requirement is clarified.

---

## REQ-21 — Modern Frontend Framework

The application must use a modern frontend framework.

Technology:

* React
* Next.js

The installed application will use Next.js/React and will be packaged using Capacitor for mobile deployment.

---

## REQ-22 — Containerization and Deployment Pipeline

The project must use modern deployment/workflow technologies.

Technology:

* Docker
* GitHub Actions

Docker will be used where appropriate for reproducible development and deployment.

GitHub Actions will be used for automated project workflows and deployment-related tasks.

---

## REQ-23 — Generative AI

The application must include a generative AI feature.

QueueFlow will provide an AI assistant/chatbot that can answer questions about queue and appointment information.

Potential examples include:

* Estimated waiting time questions
* Queue status questions
* Event information
* Appointment-related questions

Technology:

* OpenAI API or Gemini API
* Next.js server-side integration

---

# Core Product Requirements

## User Model

QueueFlow does not use permanent global organizer/attendee roles.

Every registered user can:

* Host an event
* Attend an event
* Do both

Hosting permissions are determined per event by comparing the authenticated user's ID with the event's `host_user_id`.

---

# Queue Modes

## Sequential Queue

Users join a live queue and receive a sequential token.

Example:

`#A-12`

The host can call the next person.

The system estimates waiting time based on queue and service information.

---

## Appointment Booking

Hosts define available appointment dates and time slots.

Users select an available slot.

There is no sequential live queue for appointment-only events.

---

## Both

An event may support both sequential queueing and appointment booking.

---

# Attendee Experience

## Discovery

Users can discover nearby active events using:

* Map
* List view
* Search
* Category filtering

Event cards may display:

* Event name
* Cover image
* Distance
* Current queue length
* Appointment availability
* Current status

---

## Event Details

The event page may contain:

* Title
* Description
* Host
* Location
* Google Map
* Optional YouTube video
* Ratings
* Reviews
* Live queue information
* Available appointment slots
* Comments
* Announcements

---

## Joining

Users can:

* Join a sequential queue
* Book an appointment

Before joining, they complete the host-configured intake form.

---

# No-Install Joining

Attendees do not need to install the application to join an event.

Each event can have a shareable web link such as:

`queueflow.app/join/event123`

The web flow supports:

* Name
* Phone number
* Event-specific intake information
* Queue/appointment joining

The no-install experience uses the same backend and application logic as the installed application.

---

# Digital Ticket

After joining, the attendee receives a digital ticket.

For queues:

* Token number
* Queue status
* Estimated waiting time

For appointments:

* Appointment date
* Appointment time

Possible ticket states:

* Waiting
* Next in Line
* Called
* Completed
* Cancelled

---

# Passive Queue Tracking

Ticket progress must continue server-side even if the attendee closes the application.

The system may send push notifications when:

* The ticket approaches the front
* The user is called
* The appointment is approaching
* Other important ticket events occur

---

# Host Experience

Hosts can create events with:

* Title
* Description
* Cover photo
* Category
* Location
* Queue/appointment mode
* Appointment settings
* Custom intake fields

Hosts can manage active events through a live dashboard.

---

# Host Dashboard

The dashboard must provide:

* Real-time ticket status
* Waiting users
* Next user
* Called users
* Completed users
* Call Next functionality
* Attendee intake responses
* Event announcements
* Served count
* Average service time
* Queue information

---

# Event Completion

After an attendee completes their queue or appointment, they may submit:

* 1–5 star rating
* Optional written feedback

Hosts can view ratings and feedback for their events.

---

# Edge Cases

The system should handle:

* No-shows
* Grace periods
* Skipping tickets
* Ticket cancellation
* Rejoining where appropriate
* Closing and reopening the application
* Multiple active tickets
* Empty states
* Queue completion
* Event cancellation

---

# Technology Stack

## Full-Stack Application

* Next.js
* React
* TypeScript

Next.js will be the primary application framework for both the frontend and server-side application logic.

A separate general-purpose backend will not be created unless a future requirement makes one necessary.

---

## Styling and UI

* Tailwind CSS
* Framer Motion
* React Datepicker

---

## Database / Realtime

* Firebase Firestore

Firestore will provide application data storage and real-time listeners.

---

## Authentication

* Firebase Authentication

Firebase Authentication will handle:

* User registration
* Login
* Logout
* Email verification
* Phone OTP verification
* Authenticated user state

---

## Storage

* Firebase Storage

---

## Maps

* Google Maps JavaScript API

---

## API Layer

### Modern API

* tRPC

### REST API

* Next.js Route Handlers

The application will use these where appropriate rather than introducing a separate backend solely to satisfy the API requirements.

---

## Machine Learning

* TensorFlow.js

TensorFlow.js will be used for the queue wait-time prediction model.

The model should support client-side inference so that the ML functionality can satisfy the course requirement for on-device or equivalent real-time prediction.

ML-related code will be organized under:

`ml/`

---

## Generative AI

* OpenAI API or Gemini API

AI functionality will be integrated through server-side Next.js code so that API credentials are not exposed to clients.

---

## Mobile

* Capacitor

The Next.js application will be packaged for Android/iOS using Capacitor where appropriate.

---

## DevOps

* Git
* GitHub
* GitHub Actions
* Docker

---

# Application Architecture

QueueFlow will use a Next.js-centered architecture.

```text
                         QueueFlow
                            |
                     Next.js / React
                            |
          ┌─────────────────┼─────────────────┐
          |                 |                 |
       UI Layer         Server Logic      TensorFlow.js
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
```

---

# Architecture Principles

## Single Primary Application

Next.js is the primary application framework.

We avoid creating a separate backend service unless it provides a genuine technical benefit.

This reduces unnecessary infrastructure and makes the project easier to develop, maintain, test, and deploy.

---

## Real-Time Data

Firebase Firestore handles real-time application data such as:

* Queue state
* Tickets
* Comments
* Reactions
* Event updates

---

## Server-Side Secrets

External AI API keys and other sensitive credentials must remain on the server side.

They must not be exposed to browser or mobile clients.

---

## On-Device ML

The wait-time prediction model should run using TensorFlow.js on the client/device where feasible.

The application should not require a remote ML server for every wait-time prediction.

---

# Project Structure

The planned repository structure is:

```text
QueueFlow/
├── app/
├── components/
├── features/
├── hooks/
├── lib/
├── services/
├── ml/
├── ai/
├── database/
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
```

---

# Crystal Reports

**Status: BLOCKED / PENDING INSTRUCTOR CLARIFICATION**

The exact Crystal Reports requirement must be confirmed with the instructor before implementation.

The project structure reserves:

`reports/`

for the requirement.

---

# Current Project Status

Status: **Planning / Pre-development**

Completed:

* Product concept
* Core user flows
* Feature specification
* Technology stack selection
* Course requirement mapping
* Initial architecture

Not yet completed:

* Final ERD
* Database implementation
* Next.js application
* tRPC implementation
* REST API implementation
* AI implementation
* TensorFlow.js ML implementation
* Crystal Reports clarification
* Testing
* Deployment

