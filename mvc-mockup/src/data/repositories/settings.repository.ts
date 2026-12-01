export interface SettingActor {
  publicId: string;
  email: string;
}

/** Un valor que alguien cambió: la BD solo guarda estos (el resto sale de `.env` o del default). */
export interface StoredSetting {
  key: string;
  value: unknown;
  updatedAt: Date;
  updatedBy: SettingActor | null;
}

export interface SettingsRepository {
  /** Todos los valores guardados (la tabla es pequeña: una sola consulta). */
  findAll(): Promise<StoredSetting[]>;
  /** Crea o reemplaza el valor de una clave y anota quién lo hizo. */
  upsert(key: string, value: unknown, actorPublicId: string | null): Promise<StoredSetting>;
  /** Quita el valor guardado: la clave vuelve a `.env` o al default. */
  delete(key: string): Promise<void>;
}
