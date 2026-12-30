import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ACCESS } from '../../common/auth.js';

const ROUTE_METHOD = 'method';

@Injectable()
export class AccessCheck implements OnModuleInit {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onModuleInit(): void {
    const missing = this.discovery.getControllers().flatMap(({ metatype }) => {
      const proto = metatype?.prototype;
      if (!metatype || !proto) return [];
      return this.scanner
        .getAllMethodNames(proto)
        .filter((m) => Reflect.hasMetadata(ROUTE_METHOD, proto[m]) && !this.reflector.getAllAndOverride(ACCESS, [proto[m], metatype as never]))
        .map((m) => `${metatype.name}.${m}`);
    });
    if (missing.length) throw new Error(`API chưa khai báo quyền: ${missing.join(', ')}`);
  }
}
