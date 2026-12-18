/**
 * es-hooks.ts — Zero-circular-dependency Mongoose lifecycle hooks that keep
 * @elastic/elasticsearch indices synchronized on create, save, update, and delete.
 */
import type { Schema } from 'mongoose';
import type { EsIndexKey } from '@/lib/elasticsearch';

export function attachEsSyncHooks<T>(schema: Schema<T>, indexKey: EsIndexKey) {
  schema.post('save', function (doc) {
    if (doc && (doc as unknown as { _id?: unknown })._id) {
      void import('@/lib/search-sync').then((m) =>
        m.syncDocumentToEs(indexKey, doc as unknown as Record<string, any>)
      );
    }
  });

  // Use loose hook binding for insertMany due to Mongoose v9 error-middleware overload types
  (schema as unknown as { post: (hook: string, fn: (docs: unknown) => void) => void }).post(
    'insertMany',
    function (docs: unknown) {
      if (Array.isArray(docs)) {
        void import('@/lib/search-sync').then((m) => {
          for (const doc of docs) {
            if (doc && typeof doc === 'object' && '_id' in doc) {
              void m.syncDocumentToEs(indexKey, doc as Record<string, any>);
            }
          }
        });
      }
    }
  );

  schema.post('findOneAndUpdate', function (doc) {
    if (doc && (doc as unknown as { _id?: unknown })._id) {
      void import('@/lib/search-sync').then((m) =>
        m.syncDocumentToEs(indexKey, doc as unknown as Record<string, any>)
      );
    }
  });

  schema.post('findOneAndDelete', function (doc) {
    if (doc && (doc as unknown as { _id?: unknown })._id) {
      const id = String((doc as unknown as { _id: unknown })._id);
      void import('@/lib/search-sync').then((m) => m.deleteDocumentFromEs(indexKey, id));
    }
  });

  schema.post('deleteOne', { document: true, query: false }, function () {
    const id = (this as unknown as { _id?: unknown })._id;
    if (id) {
      const str = String(id);
      void import('@/lib/search-sync').then((m) => m.deleteDocumentFromEs(indexKey, str));
    }
  });
}
