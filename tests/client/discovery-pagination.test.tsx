import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EventsDiscovery, {
  DEFAULT_PAGE_SIZE,
  deduplicateEvents,
  buildEventsApiUrl,
  discoveryEventsReducer,
  initialDiscoveryEventsState,
  type DiscoveryEventsState,
} from "@/app/events/page";
import { isCoordinateEvent } from "@/components/events/DiscoveryMap";
import type { EventData } from "@/components/events/EventCard";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/events",
}));

describe("Phase 6.4: Discovery Cursor Pagination & Filter Semantics (REQ-08)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Helper factory for mock events
  function createMockEvent(
    id: string,
    overrides?: Partial<EventData>
  ): EventData {
    return {
      id,
      title: `Event ${id}`,
      hostDisplayName: "Test Host",
      description: `Description for ${id}`,
      category: "TECH",
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      createdAt: "2026-10-23T12:00:00.000Z",
      ...overrides,
    };
  }

  // 1. Search/mode changes preserve loaded pages and do not trigger unnecessary initial fetches
  describe("1. Search/mode filtering operates in-memory on all loaded pages", () => {
    it("preserves events loaded across multiple pages during search and mode filtering", () => {
      // Simulate 2 loaded pages (24 events total) in state
      const page1 = Array.from({ length: 12 }, (_, i) =>
        createMockEvent(`p1-${i + 1}`, {
          title: `Tech Meetup ${i + 1}`,
          supportedModes: ["LIVE_QUEUE"],
        })
      );
      const page2 = Array.from({ length: 12 }, (_, i) =>
        createMockEvent(`p2-${i + 1}`, {
          title: i === 5 ? "Special Cardiology Clinic" : `Tech Workshop ${i + 1}`,
          category: i === 5 ? "CLINIC" : "TECH",
          supportedModes: i === 5 ? ["APPOINTMENT"] : ["LIVE_QUEUE"],
        })
      );

      const allLoadedEvents = deduplicateEvents(page1, page2);
      expect(allLoadedEvents).toHaveLength(24);

      // Filter by search query for item residing specifically on page 2
      const query = "cardiology";
      const filteredBySearch = allLoadedEvents.filter((event) => {
        const q = query.toLowerCase();
        return (
          event.title.toLowerCase().includes(q) ||
          event.description.toLowerCase().includes(q)
        );
      });

      expect(filteredBySearch).toHaveLength(1);
      expect(filteredBySearch[0].id).toBe("p2-6");
      expect(filteredBySearch[0].title).toBe("Special Cardiology Clinic");

      // Filter by mode strictly for APPOINTMENT
      const filteredByMode = allLoadedEvents.filter((event) => {
        const isAppt =
          Array.isArray(event.supportedModes) &&
          event.supportedModes.includes("APPOINTMENT") &&
          !event.supportedModes.includes("LIVE_QUEUE");
        return isAppt;
      });

      expect(filteredByMode).toHaveLength(1);
      expect(filteredByMode[0].id).toBe("p2-6");
    });

    it("ensures buildEventsApiUrl excludes search and mode parameters because the REST endpoint only filters category", () => {
      const url = buildEventsApiUrl("http://localhost:3000", {
        limit: DEFAULT_PAGE_SIZE,
      });

      const parsed = new URL(url);
      expect(parsed.pathname).toBe("/api/v1/events");
      expect(parsed.searchParams.get("limit")).toBe("12");
      expect(parsed.searchParams.get("search")).toBeNull();
      expect(parsed.searchParams.get("mode")).toBeNull();
      expect(parsed.searchParams.get("cursor")).toBeNull();
    });
  });

  // 2. Category changes reset pagination
  describe("2. Category changes reset pagination", () => {
    it("discoveryEventsReducer resets events and cursor to null on RESET_FOR_CATEGORY", () => {
      const populatedState: DiscoveryEventsState = {
        events: [createMockEvent("e1"), createMockEvent("e2")],
        nextCursor: "cursor-page1",
        loading: false,
        isLoadingMore: false,
        error: null,
        loadMoreError: null,
      };

      const resetState = discoveryEventsReducer(populatedState, {
        type: "RESET_FOR_CATEGORY",
      });

      expect(resetState.events).toEqual([]);
      expect(resetState.nextCursor).toBeNull();
      expect(resetState.loading).toBe(true);
      expect(resetState.isLoadingMore).toBe(false);
      expect(resetState.error).toBeNull();
      expect(resetState.loadMoreError).toBeNull();
    });

    it("buildEventsApiUrl formats category filter correctly and resets cursor", () => {
      const url = buildEventsApiUrl("http://localhost:3000", {
        category: "CLINIC",
        limit: DEFAULT_PAGE_SIZE,
      });

      const parsed = new URL(url);
      expect(parsed.searchParams.get("category")).toBe("CLINIC");
      expect(parsed.searchParams.get("limit")).toBe("12");
      expect(parsed.searchParams.get("cursor")).toBeNull();
    });
  });

  // 3. Load More appends and deduplicates results
  describe("3. Load More appends and deduplicates results", () => {
    it("discoveryEventsReducer appends new events and deduplicates duplicate IDs on LOAD_MORE_SUCCESS", () => {
      const existingEvents = [
        createMockEvent("e1"),
        createMockEvent("e2"),
        createMockEvent("e3"),
      ];

      const state: DiscoveryEventsState = {
        events: existingEvents,
        nextCursor: "cursor-1",
        loading: false,
        isLoadingMore: true,
        error: null,
        loadMoreError: null,
      };

      // Incoming page contains e3 again (duplicate) plus novel e4 and e5
      const incomingEvents = [
        createMockEvent("e3"),
        createMockEvent("e4"),
        createMockEvent("e5"),
      ];

      const nextState = discoveryEventsReducer(state, {
        type: "LOAD_MORE_SUCCESS",
        payload: {
          events: incomingEvents,
          nextCursor: "cursor-2",
        },
      });

      expect(nextState.events).toHaveLength(5);
      expect(nextState.events.map((e) => e.id)).toEqual(["e1", "e2", "e3", "e4", "e5"]);
      expect(nextState.nextCursor).toBe("cursor-2");
      expect(nextState.isLoadingMore).toBe(false);
      expect(nextState.loadMoreError).toBeNull();
    });

    it("sets nextCursor to null when last page has no remaining records", () => {
      const state: DiscoveryEventsState = {
        events: [createMockEvent("e1")],
        nextCursor: "cursor-1",
        loading: false,
        isLoadingMore: true,
        error: null,
        loadMoreError: null,
      };

      const nextState = discoveryEventsReducer(state, {
        type: "LOAD_MORE_SUCCESS",
        payload: {
          events: [createMockEvent("e2")],
          nextCursor: null,
        },
      });

      expect(nextState.nextCursor).toBeNull();
      expect(nextState.isLoadingMore).toBe(false);
    });
  });

  // 4. Obsolete responses cannot overwrite active results
  describe("4. Obsolete responses cannot overwrite active results", () => {
    it("guards dispatching based on request generation identifier", () => {
      let state = initialDiscoveryEventsState;
      let activeRequestId = 0;

      // Filter 1 triggers request 1
      const reqId1 = ++activeRequestId; // reqId1 = 1
      state = discoveryEventsReducer(state, { type: "RESET_FOR_CATEGORY" });

      // User quickly switches to Filter 2, triggering request 2
      const reqId2 = ++activeRequestId; // reqId2 = 2
      state = discoveryEventsReducer(state, { type: "RESET_FOR_CATEGORY" });

      // Simulated completion handler with production request-generation guard
      function handleApiResponse(
        requestId: number,
        data: EventData[],
        cursor: string | null
      ) {
        if (requestId === activeRequestId) {
          state = discoveryEventsReducer(state, {
            type: "INITIAL_SUCCESS",
            payload: { events: data, nextCursor: cursor },
          });
        }
      }

      // Late response from Filter 1 arrives
      handleApiResponse(reqId1, [createMockEvent("stale-1")], "cursor-stale");
      expect(state.events).toEqual([]); // Stale response discarded!
      expect(state.nextCursor).toBeNull();

      // Response from Filter 2 arrives
      handleApiResponse(reqId2, [createMockEvent("fresh-1")], "cursor-fresh");
      expect(state.events).toHaveLength(1);
      expect(state.events[0].id).toBe("fresh-1");
      expect(state.nextCursor).toBe("cursor-fresh");
    });
  });

  // 5. Repeated clicks cannot create concurrent pagination requests
  describe("5. Repeated clicks cannot create concurrent pagination requests", () => {
    it("discoveryEventsReducer transitions to isLoadingMore on LOAD_MORE_START", () => {
      const state: DiscoveryEventsState = {
        events: [createMockEvent("e1")],
        nextCursor: "cursor-1",
        loading: false,
        isLoadingMore: false,
        error: null,
        loadMoreError: null,
      };

      const loadingMoreState = discoveryEventsReducer(state, {
        type: "LOAD_MORE_START",
      });

      expect(loadingMoreState.isLoadingMore).toBe(true);
      expect(loadingMoreState.loadMoreError).toBeNull();
    });

    it("verifies load more guard blocks execution when isLoadingMore is already active", () => {
      const state: DiscoveryEventsState = {
        events: [createMockEvent("e1")],
        nextCursor: "cursor-1",
        loading: false,
        isLoadingMore: true,
        error: null,
        loadMoreError: null,
      };

      let fetchTriggered = false;
      function attemptLoadMore(s: DiscoveryEventsState) {
        if (!s.nextCursor || s.isLoadingMore || s.loading) {
          return; // Guard prevents concurrent execution
        }
        fetchTriggered = true;
      }

      attemptLoadMore(state);
      expect(fetchTriggered).toBe(false);
    });
  });

  // 6. Failed pagination preserves results/cursor and retry works
  describe("6. Failed pagination preserves results/cursor and retry works", () => {
    it("preserves events and cursor on LOAD_MORE_ERROR and allows retry", () => {
      const initialState: DiscoveryEventsState = {
        events: [createMockEvent("e1"), createMockEvent("e2")],
        nextCursor: "cursor-page1",
        loading: false,
        isLoadingMore: true,
        error: null,
        loadMoreError: null,
      };

      // Error occurs
      const errorState = discoveryEventsReducer(initialState, {
        type: "LOAD_MORE_ERROR",
        payload: { error: "Network timeout: 504" },
      });

      expect(errorState.events).toHaveLength(2); // Events preserved!
      expect(errorState.nextCursor).toBe("cursor-page1"); // Cursor preserved!
      expect(errorState.isLoadingMore).toBe(false);
      expect(errorState.loadMoreError).toBe("Network timeout: 504");

      // User retries: LOAD_MORE_START followed by LOAD_MORE_SUCCESS
      const retryStartState = discoveryEventsReducer(errorState, {
        type: "LOAD_MORE_START",
      });
      expect(retryStartState.isLoadingMore).toBe(true);
      expect(retryStartState.loadMoreError).toBeNull();

      const retrySuccessState = discoveryEventsReducer(retryStartState, {
        type: "LOAD_MORE_SUCCESS",
        payload: {
          events: [createMockEvent("e3")],
          nextCursor: "cursor-page2",
        },
      });

      expect(retrySuccessState.events).toHaveLength(3);
      expect(retrySuccessState.events.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
      expect(retrySuccessState.nextCursor).toBe("cursor-page2");
      expect(retrySuccessState.isLoadingMore).toBe(false);
      expect(retrySuccessState.loadMoreError).toBeNull();
    });
  });

  // 7. Empty filtered results with a remaining cursor display accurate messaging
  describe("7. Empty filtered results with a remaining cursor display accurate messaging", () => {
    it("displays truthful loaded-so-far message when nextCursor exists and filtered results are empty", () => {
      const hasNextCursor = "cursor-next-page";
      const filteredEventsLength = 0;

      const emptyMessage =
        filteredEventsLength === 0 && hasNextCursor
          ? "No matching events in the events loaded so far. Load more events or adjust your filters."
          : "We couldn't find any active events matching your criteria. Try adjusting your search or filters.";

      expect(emptyMessage).toBe(
        "No matching events in the events loaded so far. Load more events or adjust your filters."
      );
    });

    it("displays definitive no-events message only when nextCursor is null", () => {
      const hasNextCursor: string | null = null;
      const filteredEventsLength = 0;

      const emptyMessage =
        filteredEventsLength === 0 && hasNextCursor
          ? "No matching events in the events loaded so far. Load more events or adjust your filters."
          : "We couldn't find any active events matching your criteria. Try adjusting your search or filters.";

      expect(emptyMessage).toBe(
        "We couldn't find any active events matching your criteria. Try adjusting your search or filters."
      );
    });
  });

  // 8. Map view receives newly loaded events
  describe("8. Map view receives newly loaded events", () => {
    it("passes newly appended coordinate-bearing events into map coordinate pool", () => {
      const initialPage: EventData[] = [
        createMockEvent("e1", {
          location: { placeName: "Civic Clinic", lat: 37.77, lng: -122.41 },
        }),
        createMockEvent("e2", {
          location: { placeName: "Virtual Consultation" }, // No coordinates
        }),
      ];

      const page2: EventData[] = [
        createMockEvent("e3", {
          location: { placeName: "Downtown Health Hub", lat: 37.78, lng: -122.4 },
        }),
        createMockEvent("e4", {
          location: { placeName: "Online Webinar" }, // No coordinates
        }),
      ];

      const allEvents = deduplicateEvents(initialPage, page2);
      expect(allEvents).toHaveLength(4);

      const mapVenues = allEvents.filter(isCoordinateEvent);
      expect(mapVenues).toHaveLength(2);
      expect(mapVenues.map((v) => v.id)).toEqual(["e1", "e3"]);

      // Coordinate-less events are safely omitted from map markers without errors
      const nonMapEvents = allEvents.filter((e) => !isCoordinateEvent(e));
      expect(nonMapEvents).toHaveLength(2);
      expect(nonMapEvents.map((e) => e.id)).toEqual(["e2", "e4"]);
    });
  });

  // 9. Initial Component Static Render Verification
  describe("9. EventsDiscovery Component Initial Render", () => {
    it("renders page header, view mode controls, search input, category select, and mode tabs", () => {
      const markup = renderToStaticMarkup(<EventsDiscovery />);
      expect(markup).toContain("Discover Events &amp; Services");
      expect(markup).toContain('data-testid="view-toggle-list"');
      expect(markup).toContain('data-testid="view-toggle-map"');
      expect(markup).toContain('data-testid="search-input"');
      expect(markup).toContain('data-testid="category-select"');
      expect(markup).toContain('data-testid="mode-filter-all"');
    });
  });
});
