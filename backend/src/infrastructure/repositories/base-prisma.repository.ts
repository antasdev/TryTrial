import { Prisma } from "../../../generated/prisma/client";
import {
  extractUniqueConstraintFields,
  isPrismaUniqueConstraintError,
} from "../database/prisma/prisma-error.util";
import { PrismaService } from "../database/prisma/prisma.service";

export interface PrismaModelDelegate<
  TRecord,
  TWhereUniqueInput,
  TWhereInput,
  TCreateInput,
  TUpdateInput,
> {
  findUnique(args: { where: TWhereUniqueInput }): PromiseLike<TRecord | null>;
  findFirst(args?: { where?: TWhereInput }): PromiseLike<TRecord | null>;
  findMany(args?: {
    where?: TWhereInput;
    skip?: number;
    take?: number;
  }): PromiseLike<TRecord[]>;
  create(args: { data: TCreateInput }): PromiseLike<TRecord>;
  update(args: {
    where: TWhereUniqueInput;
    data: TUpdateInput;
  }): PromiseLike<TRecord>;
  count(args?: { where?: TWhereInput; take?: number }): PromiseLike<number>;
}

/**
 * Shared Prisma infrastructure base repository providing strictly typed
 * non-destructive CRUD helpers, transaction execution, and Neon P2002 parsing.
 */
export abstract class BasePrismaRepository<
  TRecord,
  TWhereUniqueInput,
  TWhereInput,
  TCreateInput,
  TUpdateInput,
> {
  protected constructor(protected readonly prisma: PrismaService) {}

  protected abstract getModelDelegate(
    tx?: Prisma.TransactionClient,
  ): PrismaModelDelegate<
    TRecord,
    TWhereUniqueInput,
    TWhereInput,
    TCreateInput,
    TUpdateInput
  >;

  protected async findUniqueRecord(
    where: TWhereUniqueInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TRecord | null> {
    return this.getModelDelegate(tx).findUnique({ where });
  }

  protected async findFirstRecord(
    where?: TWhereInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TRecord | null> {
    return this.getModelDelegate(tx).findFirst(where ? { where } : undefined);
  }

  protected async findManyRecords(
    options?: { where?: TWhereInput; skip?: number; take?: number },
    tx?: Prisma.TransactionClient,
  ): Promise<TRecord[]> {
    return this.getModelDelegate(tx).findMany(options);
  }

  protected async createRecord(
    data: TCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TRecord> {
    return this.getModelDelegate(tx).create({ data });
  }

  protected async updateRecord(
    where: TWhereUniqueInput,
    data: TUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TRecord> {
    return this.getModelDelegate(tx).update({ where, data });
  }

  protected async countRecords(
    where?: TWhereInput,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    return this.getModelDelegate(tx).count(where ? { where } : undefined);
  }

  protected async existsRecord(
    where: TWhereInput,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const matched = await this.getModelDelegate(tx).count({ where, take: 1 });
    return matched > 0;
  }

  protected async runInTransaction<TResult>(
    operation: (tx: Prisma.TransactionClient) => Promise<TResult>,
    options?: { maxWait?: number; timeout?: number },
  ): Promise<TResult> {
    return options
      ? this.prisma.$transaction(operation, options)
      : this.prisma.$transaction(operation);
  }

  protected isUniqueConstraintError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return isPrismaUniqueConstraintError(error);
  }

  protected getUniqueConstraintFields(
    error: Prisma.PrismaClientKnownRequestError,
  ): string[] {
    return extractUniqueConstraintFields(error);
  }
}
