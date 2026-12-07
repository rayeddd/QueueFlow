# QueueFlow

### Less waiting. Better experiences. Smarter queues.

QueueFlow is a full-stack virtual queue and appointment management platform designed to make accessing services easier for attendees and managing customer flow simpler for service providers.

By bringing virtual queues, appointment scheduling, venue discovery, and real-time updates into one platform, QueueFlow eliminates the need for traditional waiting lines and creates a more organized service experience.

Built for Web and Android, QueueFlow connects attendees and service providers through a unified platform where visits can be discovered, scheduled, managed, and tracked.

---

## Features

### For Attendees

- **Explore & Discover:** Discover venues, events, and available services through an interactive discovery experience.
- **Virtual Queues:** Join walk-in queues remotely and receive unique sequential queue tokens.
- **Live Queue Tracking:** Monitor queue position and estimated waiting times in real time.
- **Appointment Booking:** Browse available dates and time slots, book appointments, and manage reservations.
- **Visit Management:** View active tickets, track upcoming appointments, and cancel bookings when necessary.
- **Notifications:** Receive relevant updates through push notifications.
- **Community Engagement:** Interact with hosts through announcements, comments, reactions, ratings, and reviews.

### For Hosts

- **Event Management:** Create, edit, and manage service events with detailed information, locations, and cover images.
- **Queue Operations:** Start, pause, resume, and end queue sessions while managing attendee flow.
- **Attendee Management:** Call the next attendee, complete visits, skip tickets, and manage no-shows.
- **Appointment Scheduling:** Configure operating days, appointment durations, available slots, and booking capacities.
- **Announcements:** Communicate important updates directly to attendees.
- **Feedback Management:** Engage with attendees and receive ratings and reviews.
- **AI Queue Assistant:** Access AI-powered assistance for queue-related questions and operational guidance.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Web | Next.js 16, React 19, TypeScript |
| Android | Capacitor 8, Vite 6, React 19 |
| Styling | Tailwind CSS v4 |
| API & Backend | tRPC v11, Zod v4, Next.js |
| Authentication | Firebase Authentication |
| Database | Cloud Firestore |
| Server Operations | Firebase Admin SDK |
| Notifications | Firebase Cloud Messaging |
| AI | Google Gemini API |
| Machine Learning | TensorFlow.js |
| Testing | Vitest, Firebase Rules Unit Testing |

---

## Getting Started

### Prerequisites

- Node.js 22 or later
- npm
- Firebase project with Authentication and Cloud Firestore configured
- Android Studio, JDK 21, and Android SDK (for Android development)

### Web Application

Clone the repository and install dependencies:

```bash
git clone https://github.com/rayeddd/QueueFlow.git
cd QueueFlow
npm install
```

Create your environment configuration:

```bash
cp .env.example .env.local
```

Configure the required Firebase client and Admin SDK credentials, application secrets, and optional integration credentials.

Start the development server:

```bash
npm run dev
```

Visit `http://localhost:3000` to access the application.

### Android Application

Navigate to the mobile directory:

```bash
cd mobile
npm install
```

Configure the mobile environment:

```bash
cp .env.example .env.local
```

Set the required Firebase configuration and API base URL.

Build and synchronize the Android application:

```bash
npm run build
npx cap sync android
```

Build the debug APK:

```bash
cd android
./gradlew assembleDebug
```

The generated APK will be available at:

`mobile/android/app/build/outputs/apk/debug/app-debug.apk`

---

## Testing

Run the automated test suite and quality checks from the repository root:

```bash
npx vitest run
npm run lint
npx tsc --noEmit
```

Run Firestore security rules tests:

```bash
npm run test:rules:emulator
```

---

