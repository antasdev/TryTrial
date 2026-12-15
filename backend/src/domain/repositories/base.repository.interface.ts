/**
 * Minimal opt-in read/existence contract for domain entities identified by ID.
 * Repositories remain free to define only aggregate-specific operations without
 * implementing unused CRUD or hard-delete methods.
 */
export interface IBaseRepository<TDomain, TId = string> {
  findById(id: TId): Promise<TDomain | null>;
  existsById(id: TId): Promise<boolean>;
}
