import { Prisma } from "../../../generated/prisma/client";
import { PrismaService } from "../database/prisma/prisma.service";
import {
  BasePrismaRepository,
  PrismaModelDelegate,
} from "./base-prisma.repository";

interface TestRecord {
  id: string;
  name: string;
}

interface TestWhereUnique {
  id: string;
}

interface TestWhere {
  name?: string;
}

interface TestCreate {
  name: string;
}

interface TestUpdate {
  name?: string;
}

type TestDelegate = PrismaModelDelegate<
  TestRecord,
  TestWhereUnique,
  TestWhere,
  TestCreate,
  TestUpdate
>;

class TestRepository extends BasePrismaRepository<
  TestRecord,
  TestWhereUnique,
  TestWhere,
  TestCreate,
  TestUpdate
> {
  constructor(
    prisma: PrismaService,
    private readonly defaultDelegate: TestDelegate,
    private readonly txDelegate?: TestDelegate,
  ) {
    super(prisma);
  }

  protected getModelDelegate(tx?: Prisma.TransactionClient): TestDelegate {
    return tx && this.txDelegate ? this.txDelegate : this.defaultDelegate;
  }

  findById(id: string): Promise<TestRecord | null> {
    return this.findUniqueRecord({ id });
  }

  findOneByName(name: string): Promise<TestRecord | null> {
    return this.findFirstRecord({ name });
  }

  listAll(skip?: number, take?: number): Promise<TestRecord[]> {
    return this.findManyRecords({ skip, take });
  }

  createOne(name: string, useTx = false): Promise<TestRecord> {
    if (!useTx) {
      return this.createRecord({ name });
    }
    return this.runInTransaction((tx) => this.createRecord({ name }, tx));
  }

  updateName(id: string, name: string): Promise<TestRecord> {
    return this.updateRecord({ id }, { name });
  }

  countAll(name?: string): Promise<number> {
    return this.countRecords(name ? { name } : undefined);
  }

  existsByName(name: string): Promise<boolean> {
    return this.existsRecord({ name });
  }

  checkUniqueFields(error: unknown): string[] {
    if (this.isUniqueConstraintError(error)) {
      return this.getUniqueConstraintFields(error);
    }
    return [];
  }
}

describe("BasePrismaRepository", () => {
  const createMockDelegate = (): jest.Mocked<TestDelegate> => ({
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
  });

  it("handles successful lookup, list, create, update, count, and exists operations", async () => {
    const delegate = createMockDelegate();
    const prisma = { $transaction: jest.fn() } as unknown as PrismaService;
    const repo = new TestRepository(prisma, delegate);

    delegate.findUnique.mockResolvedValueOnce({ id: "id-1", name: "FC Kochi" });
    delegate.findFirst.mockResolvedValueOnce({ id: "id-1", name: "FC Kochi" });
    delegate.findMany.mockResolvedValueOnce([{ id: "id-1", name: "FC Kochi" }]);
    delegate.create.mockResolvedValueOnce({ id: "id-2", name: "Malabar FC" });
    delegate.update.mockResolvedValueOnce({ id: "id-2", name: "Calicut FC" });
    delegate.count.mockResolvedValueOnce(5).mockResolvedValueOnce(1);

    await expect(repo.findById("id-1")).resolves.toEqual({
      id: "id-1",
      name: "FC Kochi",
    });
    await expect(repo.findOneByName("FC Kochi")).resolves.toEqual({
      id: "id-1",
      name: "FC Kochi",
    });
    await expect(repo.listAll(0, 10)).resolves.toEqual([
      { id: "id-1", name: "FC Kochi" },
    ]);
    await expect(repo.createOne("Malabar FC")).resolves.toEqual({
      id: "id-2",
      name: "Malabar FC",
    });
    await expect(repo.updateName("id-2", "Calicut FC")).resolves.toEqual({
      id: "id-2",
      name: "Calicut FC",
    });
    await expect(repo.countAll()).resolves.toBe(5);
    await expect(repo.existsByName("Calicut FC")).resolves.toBe(true);
    expect(delegate.count).toHaveBeenLastCalledWith({
      where: { name: "Calicut FC" },
      take: 1,
    });
  });

  it("handles not-found records cleanly without throwing", async () => {
    const delegate = createMockDelegate();
    const prisma = { $transaction: jest.fn() } as unknown as PrismaService;
    const repo = new TestRepository(prisma, delegate);

    delegate.findUnique.mockResolvedValueOnce(null);
    delegate.findFirst.mockResolvedValueOnce(null);
    delegate.findMany.mockResolvedValueOnce([]);
    delegate.count.mockResolvedValueOnce(0);

    await expect(repo.findById("missing-id")).resolves.toBeNull();
    await expect(repo.findOneByName("Missing")).resolves.toBeNull();
    await expect(repo.listAll()).resolves.toEqual([]);
    await expect(repo.existsByName("Missing")).resolves.toBe(false);
  });

  it("propagates database errors and exposes Neon P2002 helpers", async () => {
    const delegate = createMockDelegate();
    const prisma = { $transaction: jest.fn() } as unknown as PrismaService;
    const repo = new TestRepository(prisma, delegate);

    const dbError = new Prisma.PrismaClientKnownRequestError(
      "Record not found",
      {
        code: "P2025",
        clientVersion: "7.10.1",
      },
    );
    delegate.update.mockRejectedValueOnce(dbError);

    await expect(repo.updateName("missing", "New Name")).rejects.toBe(dbError);

    const neonUniqueError = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint",
      {
        code: "P2002",
        clientVersion: "7.10.1",
        meta: {
          driverAdapterError: {
            cause: {
              kind: "UniqueConstraintViolation",
              constraint: { fields: ["name", "district"] },
            },
          },
        },
      },
    );

    expect(repo.checkUniqueFields(neonUniqueError)).toEqual([
      "name",
      "district",
    ]);
    expect(repo.checkUniqueFields(dbError)).toEqual([]);
  });

  it("executes transactional operations using the transaction delegate", async () => {
    const defaultDelegate = createMockDelegate();
    const txDelegate = createMockDelegate();
    txDelegate.create.mockResolvedValueOnce({
      id: "id-tx",
      name: "Tx Club",
    });

    const prisma = {
      $transaction: jest.fn(
        async (cb: (tx: Prisma.TransactionClient) => Promise<TestRecord>) =>
          cb({} as Prisma.TransactionClient),
      ),
    } as unknown as PrismaService;

    const repo = new TestRepository(prisma, defaultDelegate, txDelegate);

    await expect(repo.createOne("Tx Club", true)).resolves.toEqual({
      id: "id-tx",
      name: "Tx Club",
    });
    expect(txDelegate.create).toHaveBeenCalledWith({
      data: { name: "Tx Club" },
    });
    expect(defaultDelegate.create).not.toHaveBeenCalled();
  });
});
