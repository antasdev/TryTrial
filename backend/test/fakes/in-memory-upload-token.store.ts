import type {
  ConsumeUploadTokenInput,
  IUploadTokenStore,
} from "../../src/application/interfaces/upload-token-store.interface";

export class InMemoryUploadTokenStore
  implements jest.Mocked<IUploadTokenStore>
{
  readonly consumedJtis = new Set<string>();

  reset(): void {
    this.consumedJtis.clear();
  }

  consumeOnce: jest.MockedFunction<IUploadTokenStore["consumeOnce"]> = jest.fn(
    (input: ConsumeUploadTokenInput): Promise<boolean> => {
      if (!input.jti || this.consumedJtis.has(input.jti)) {
        return Promise.resolve(false);
      }
      this.consumedJtis.add(input.jti);
      return Promise.resolve(true);
    },
  );
}
