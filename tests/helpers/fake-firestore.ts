/**
 * Minimal in-memory Firestore double for transaction tests.
 *
 * It implements just what the QueueFlow queue procedures use and, crucially,
 * emulates Firestore's optimistic concurrency: a transaction records the version of
 * every document it reads and, at commit, retries its callback if any of them changed.
 * It also enforces the real constraints that matter here:
 *   - `update()` on a missing document fails (NOT_FOUND)
 *   - `create()` on an existing document fails (ALREADY_EXISTS)
 */

type DocData = Record<string, unknown>;

interface StoredDoc {
  data: DocData;
  version: number;
}

export class FakeDocRef {
  constructor(
    readonly db: FakeFirestore,
    readonly path: string
  ) {}

  get id(): string {
    return this.path.split("/").pop()!;
  }

  get parent(): FakeCollection {
    const parentPath = this.path.slice(0, this.path.lastIndexOf("/"));
    return new FakeCollection(this.db, parentPath);
  }

  collection(name: string): FakeCollection {
    return new FakeCollection(this.db, `${this.path}/${name}`);
  }

  async get(): Promise<FakeDocSnapshot> {
    const stored = this.db.docs.get(this.path);
    return {
      exists: stored !== undefined,
      id: this.id,
      ref: this,
      data: () => (stored ? structuredCloneSafe(stored.data) : undefined),
    };
  }

  async set(data: DocData, options?: { merge?: boolean }): Promise<void> {
    const existing = this.db.docs.get(this.path);
    const finalData = options?.merge && existing ? { ...existing.data, ...data } : { ...data };
    this.db.docs.set(this.path, { data: finalData, version: (existing?.version ?? 0) + 1 });
  }

  async update(data: DocData): Promise<void> {
    const existing = this.db.docs.get(this.path);
    if (!existing) throw new Error(`NOT_FOUND: ${this.path}`);
    this.db.docs.set(this.path, { data: { ...existing.data, ...data }, version: existing.version + 1 });
  }

  async delete(): Promise<void> {
    this.db.docs.delete(this.path);
  }
}

interface Filter {
  field: string;
  op: "==" | "in" | "<" | "<=" | ">" | ">=";
  value: unknown;
}

function getField(data: DocData, field: string): unknown {
  return field.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object") return (acc as DocData)[key];
    return undefined;
  }, data);
}

interface OrderByClause {
  field: string;
  direction: "asc" | "desc";
}

export class FakeQuery {
  constructor(
    readonly db: FakeFirestore,
    readonly collectionPath: string,
    readonly filters: Filter[] = [],
    readonly limitCount: number | null = null,
    readonly orderBys: OrderByClause[] = [],
    readonly startAfterDoc: FakeDocSnapshot | null = null
  ) {}

  where(field: string, op: "==" | "in" | "<" | "<=" | ">" | ">=", value: unknown): FakeQuery {
    return new FakeQuery(
      this.db,
      this.collectionPath,
      [...this.filters, { field, op, value }],
      this.limitCount,
      this.orderBys,
      this.startAfterDoc
    );
  }

  orderBy(field: string, direction: "asc" | "desc" = "asc"): FakeQuery {
    return new FakeQuery(
      this.db,
      this.collectionPath,
      this.filters,
      this.limitCount,
      [...this.orderBys, { field, direction }],
      this.startAfterDoc
    );
  }

  startAfter(doc: FakeDocSnapshot): FakeQuery {
    return new FakeQuery(
      this.db,
      this.collectionPath,
      this.filters,
      this.limitCount,
      this.orderBys,
      doc
    );
  }

  limit(n: number): FakeQuery {
    return new FakeQuery(
      this.db,
      this.collectionPath,
      this.filters,
      n,
      this.orderBys,
      this.startAfterDoc
    );
  }

  count(): { get: () => Promise<{ data: () => { count: number } }> } {
    return {
      get: async () => {
        const snap = await this.get();
        return {
          data: () => ({ count: snap.docs.length }),
        };
      },
    };
  }

  async get(): Promise<{ empty: boolean; docs: FakeDocSnapshot[] }> {
    const prefix = `${this.collectionPath}/`;
    const docs: FakeDocSnapshot[] = [];
    for (const [path, stored] of this.db.docs) {
      if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) continue;
      const matches = this.filters.every(({ field, op, value }) => {
        const actual = getField(stored.data, field);
        if (op === "==") return actual === value;
        if (op === "in") return Array.isArray(value) && value.includes(actual);
        if (op === "<") return typeof actual === "number" && typeof value === "number" && actual < value;
        if (op === "<=") return typeof actual === "number" && typeof value === "number" && actual <= value;
        if (op === ">") return typeof actual === "number" && typeof value === "number" && actual > value;
        if (op === ">=") return typeof actual === "number" && typeof value === "number" && actual >= value;
        return false;
      });
      if (matches) {
        docs.push({
          exists: true,
          id: path.slice(path.lastIndexOf("/") + 1),
          ref: new FakeDocRef(this.db, path),
          data: () => structuredCloneSafe(stored.data),
        });
      }
    }

    if (this.orderBys.length > 0) {
      docs.sort((a, b) => {
        for (const { field, direction } of this.orderBys) {
          const factor = direction === "desc" ? -1 : 1;
          const valA = field === "__name__" ? a.id : getField(a.data()!, field);
          const valB = field === "__name__" ? b.id : getField(b.data()!, field);
          if (valA === valB) continue;
          if (valA === undefined) return 1;
          if (valB === undefined) return -1;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return (valA as any) < (valB as any) ? -factor : factor;
        }
        return 0;
      });
    }

    let ordered = docs;
    if (this.startAfterDoc) {
      const idx = ordered.findIndex((doc) => doc.id === this.startAfterDoc!.id);
      if (idx !== -1) {
        ordered = ordered.slice(idx + 1);
      }
    }

    const sliced = this.limitCount !== null ? ordered.slice(0, this.limitCount) : ordered;
    return { empty: sliced.length === 0, docs: sliced };
  }
}

export class FakeCollection extends FakeQuery {
  constructor(db: FakeFirestore, path: string) {
    super(db, path);
  }

  get id(): string {
    return this.collectionPath.split("/").pop()!;
  }

  get parent(): FakeDocRef | null {
    const lastSlash = this.collectionPath.lastIndexOf("/");
    if (lastSlash === -1) return null;
    return new FakeDocRef(this.db, this.collectionPath.slice(0, lastSlash));
  }

  doc(id?: string): FakeDocRef {
    return new FakeDocRef(this.db, `${this.collectionPath}/${id ?? this.db.nextId()}`);
  }
}

export class FakeCollectionGroup {
  constructor(
    readonly db: FakeFirestore,
    readonly collectionId: string,
    readonly filters: Filter[] = [],
    readonly limitCount: number | null = null
  ) {}

  where(field: string, op: "==" | "in" | "<" | "<=" | ">" | ">=", value: unknown): FakeCollectionGroup {
    return new FakeCollectionGroup(
      this.db,
      this.collectionId,
      [...this.filters, { field, op, value }],
      this.limitCount
    );
  }

  limit(n: number): FakeCollectionGroup {
    return new FakeCollectionGroup(this.db, this.collectionId, this.filters, n);
  }

  async get(): Promise<{ empty: boolean; docs: FakeDocSnapshot[] }> {
    const docs: FakeDocSnapshot[] = [];
    for (const [path, stored] of this.db.docs) {
      const parts = path.split("/");
      if (parts.length >= 2 && parts[parts.length - 2] === this.collectionId) {
        const matches = this.filters.every(({ field, op, value }) => {
          const actual = getField(stored.data, field);
          if (op === "==") return actual === value;
          if (op === "in") return Array.isArray(value) && value.includes(actual);
          if (op === "<") return typeof actual === "number" && typeof value === "number" && actual < value;
          if (op === "<=") return typeof actual === "number" && typeof value === "number" && actual <= value;
          if (op === ">") return typeof actual === "number" && typeof value === "number" && actual > value;
          if (op === ">=") return typeof actual === "number" && typeof value === "number" && actual >= value;
          return false;
        });
        if (matches) {
          docs.push({
            exists: true,
            id: parts[parts.length - 1],
            ref: new FakeDocRef(this.db, path),
            data: () => structuredCloneSafe(stored.data),
          });
        }
        if (this.limitCount !== null && docs.length >= this.limitCount) break;
      }
    }
    return { empty: docs.length === 0, docs };
  }
}

export interface FakeDocSnapshot {
  exists: boolean;
  id: string;
  ref: FakeDocRef;
  data: () => DocData | undefined;
}

type PendingWrite =
  | { kind: "create"; ref: FakeDocRef; data: DocData }
  | { kind: "set"; ref: FakeDocRef; data: DocData; merge?: boolean }
  | { kind: "update"; ref: FakeDocRef; data: DocData }
  | { kind: "delete"; ref: FakeDocRef };

export class FakeTransaction {
  private reads = new Map<string, number>();
  private writes: PendingWrite[] = [];

  constructor(private readonly db: FakeFirestore) {}

  async get(target: FakeDocRef): Promise<FakeDocSnapshot>;
  async get(target: FakeQuery): Promise<{ empty: boolean; docs: FakeDocSnapshot[] }>;
  async get(target: FakeDocRef | FakeQuery) {
    // Yield so that concurrently started transactions interleave their reads.
    await Promise.resolve();

    if (target instanceof FakeDocRef) {
      const stored = this.db.docs.get(target.path);
      this.reads.set(target.path, stored?.version ?? 0);
      return this.snapshot(target, stored);
    }

    const prefix = `${target.collectionPath}/`;
    const docs: FakeDocSnapshot[] = [];
    for (const [path, stored] of this.db.docs) {
      if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) continue;
      const matches = target.filters.every(({ field, op, value }) => {
        const actual = getField(stored.data, field);
        return op === "==" ? actual === value : Array.isArray(value) && value.includes(actual);
      });
      if (matches) docs.push(this.snapshot(new FakeDocRef(this.db, path), stored));
      if (target.limitCount !== null && docs.length >= target.limitCount) break;
    }
    return { empty: docs.length === 0, docs };
  }

  create(ref: FakeDocRef, data: DocData) {
    this.writes.push({ kind: "create", ref, data });
    return this;
  }

  set(ref: FakeDocRef, data: DocData, options?: { merge?: boolean }) {
    this.writes.push({ kind: "set", ref, data, merge: options?.merge });
    return this;
  }

  update(ref: FakeDocRef, data: DocData) {
    this.writes.push({ kind: "update", ref, data });
    return this;
  }

  delete(ref: FakeDocRef) {
    this.writes.push({ kind: "delete", ref });
    return this;
  }

  /** Returns false when a document read by this transaction changed (caller retries). */
  tryCommit(): boolean {
    for (const [path, version] of this.reads) {
      if ((this.db.docs.get(path)?.version ?? 0) !== version) return false;
    }

    // Validate every write before applying any, so a failure leaves state untouched.
    for (const write of this.writes) {
      const exists = this.db.docs.has(write.ref.path);
      if (write.kind === "create" && exists) throw new Error(`ALREADY_EXISTS: ${write.ref.path}`);
      if (write.kind === "update" && !exists) throw new Error(`NOT_FOUND: ${write.ref.path}`);
    }

    for (const write of this.writes) {
      if (write.kind === "delete") {
        this.db.docs.delete(write.ref.path);
        continue;
      }
      const existing = this.db.docs.get(write.ref.path);
      const data =
        write.kind === "update" || (write.kind === "set" && write.merge && existing)
          ? { ...existing!.data, ...write.data }
          : { ...write.data };
      if (write.kind === "create") this.db.createdPaths.push(write.ref.path);
      this.db.docs.set(write.ref.path, { data, version: (existing?.version ?? 0) + 1 });
    }
    return true;
  }

  private snapshot(ref: FakeDocRef, stored: StoredDoc | undefined): FakeDocSnapshot {
    return {
      exists: stored !== undefined,
      id: ref.id,
      ref,
      data: () => (stored ? structuredCloneSafe(stored.data) : undefined),
    };
  }
}

// Firestore sentinels (FieldValue.serverTimestamp()) are class instances; keep them by reference.
function structuredCloneSafe(data: DocData): DocData {
  return { ...data };
}

export class FakeFirestore {
  docs = new Map<string, StoredDoc>();
  /** Paths written via `transaction.create`, in order. */
  createdPaths: string[] = [];
  /** Number of times a transaction callback had to be retried because of a conflict. */
  retries = 0;
  private idCounter = 0;

  nextId(): string {
    return `auto-id-${++this.idCounter}`;
  }

  collection(path: string): FakeCollection {
    return new FakeCollection(this, path);
  }

  collectionGroup(id: string): FakeCollectionGroup {
    return new FakeCollectionGroup(this, id);
  }

  async getAll(...refs: FakeDocRef[]): Promise<FakeDocSnapshot[]> {
    return Promise.all(refs.map((r) => r.get()));
  }

  batch() {
    const operations: Array<() => void> = [];
    return {
      set: (ref: FakeDocRef, data: DocData, options?: { merge?: boolean }) => {
        operations.push(() => {
          const existing = this.docs.get(ref.path);
          const finalData = options?.merge && existing ? { ...existing.data, ...data } : { ...data };
          this.docs.set(ref.path, { data: finalData, version: (existing?.version ?? 0) + 1 });
        });
      },
      update: (ref: FakeDocRef, data: DocData) => {
        operations.push(() => {
          const existing = this.docs.get(ref.path);
          if (existing) {
            this.docs.set(ref.path, { data: { ...existing.data, ...data }, version: existing.version + 1 });
          }
        });
      },
      delete: (ref: FakeDocRef) => {
        operations.push(() => {
          this.docs.delete(ref.path);
        });
      },
      commit: async () => {
        for (const op of operations) op();
      },
    };
  }

  seed(path: string, data: DocData): void {
    this.docs.set(path, { data, version: 1 });
  }

  getData(path: string): DocData | undefined {
    return this.docs.get(path)?.data;
  }

  /** Paths of documents directly inside a collection. */
  listPaths(collectionPath: string): string[] {
    const prefix = `${collectionPath}/`;
    return [...this.docs.keys()].filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"));
  }

  async runTransaction<T>(fn: (tx: FakeTransaction) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const tx = new FakeTransaction(this);
      const result = await fn(tx);
      if (tx.tryCommit()) return result;
      this.retries++;
    }
    throw new Error("Transaction exceeded retry limit");
  }
}
