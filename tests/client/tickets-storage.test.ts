import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  saveActiveTicketPointer,
  getActiveTicketPointer,
  clearActiveTicketPointer,
} from "@/lib/tickets/storage";

class MockLocalStorage {
  store: Record<string, string> = {};

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }
}

describe("lib/tickets/storage (Task 7.6A local pointer)", () => {
  let mockStorage: MockLocalStorage;

  beforeEach(() => {
    mockStorage = new MockLocalStorage();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (global as any).window = {
      localStorage: mockStorage,
    };
  });

  afterEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (global as any).window;
    vi.restoreAllMocks();
  });

  it("saves and retrieves active ticket pointer", () => {
    saveActiveTicketPointer("evt_1", "t_100", "A15");

    const pointer = getActiveTicketPointer("evt_1");
    expect(pointer).not.toBeNull();
    expect(pointer?.eventId).toBe("evt_1");
    expect(pointer?.ticketId).toBe("t_100");
    expect(pointer?.displayToken).toBe("A15");
    expect(typeof pointer?.savedAt).toBe("number");
  });

  it("returns null when no pointer exists for the event", () => {
    expect(getActiveTicketPointer("evt_unknown")).toBeNull();
  });

  it("clears active ticket pointer", () => {
    saveActiveTicketPointer("evt_1", "t_100", "A15");
    expect(getActiveTicketPointer("evt_1")).not.toBeNull();

    clearActiveTicketPointer("evt_1");
    expect(getActiveTicketPointer("evt_1")).toBeNull();
  });

  it("handles corrupted or invalid JSON in localStorage safely without throwing", () => {
    mockStorage.setItem("queueflow_active_ticket_evt_1", "invalid-json{");

    expect(getActiveTicketPointer("evt_1")).toBeNull();
  });

  it("rejects pointer if stored eventId does not match requested eventId", () => {
    mockStorage.setItem(
      "queueflow_active_ticket_evt_1",
      JSON.stringify({ eventId: "evt_different", ticketId: "t_1" })
    );

    expect(getActiveTicketPointer("evt_1")).toBeNull();
  });

  it("gracefully catches localStorage exceptions (e.g. storage disabled/quota)", () => {
    vi.spyOn(mockStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    expect(() => saveActiveTicketPointer("evt_1", "t_1")).not.toThrow();
  });

  it("returns null when executed in non-window/SSR environment", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (global as any).window;

    expect(() => saveActiveTicketPointer("evt_1", "t_1")).not.toThrow();
    expect(getActiveTicketPointer("evt_1")).toBeNull();
    expect(() => clearActiveTicketPointer("evt_1")).not.toThrow();
  });
});
