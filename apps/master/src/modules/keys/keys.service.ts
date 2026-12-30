import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type KeyPair, type ReleaseManifest, generateKeyPair, signJob, signRelease } from '@opshub/shared';
import { DataSource } from 'typeorm';
import { MasterConfig } from '../../config/master-config.js';
import { Meta } from './meta.entity.js';

const KEY = 'signing_keys';

@Injectable()
export class KeysService implements OnModuleInit {
  private keys!: KeyPair;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly config: MasterConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    const row = await this.ds.manager.findOneBy(Meta, { key: KEY });
    if (row) {
      this.keys = row.value as KeyPair;
      return;
    }
    this.keys = generateKeyPair();
    await this.ds.manager.insert(Meta, { key: KEY, value: this.keys as object });
    this.config.log('Đã tạo khóa ký job mới (Ed25519)');
  }

  get publicKey(): string {
    return this.keys.publicKey;
  }

  signJob(job: object): string {
    return signJob(job, this.keys.privateKey);
  }

  signRelease(manifest: ReleaseManifest): string {
    return signRelease(manifest, this.keys.privateKey);
  }
}
