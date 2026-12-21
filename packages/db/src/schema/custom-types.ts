import { customType } from 'drizzle-orm/pg-core';

export const citext = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'citext';
  },
});

export const ltree = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'ltree';
  },
});

export const xid8 = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'xid8';
  },
});

export const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'inet';
  },
});
