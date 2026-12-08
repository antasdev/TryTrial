import { Injectable } from "@nestjs/common";

export interface ServiceStatus {
  status: string;
  service: string;
}

@Injectable()
export class AppService {
  getStatus(): ServiceStatus {
    return {
      status: "ok",
      service: "trytrial-backend",
    };
  }
}
