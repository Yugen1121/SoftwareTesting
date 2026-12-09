const db = require("../../src/database/connection");
const userRepo = require("../../src/repositories/user.repository");
const userData = require("./helpers/models/users");

describe("User integration test", () => {
  let client;
  let existingUsers;

  beforeEach(async () => {
    client = await db.pool.connect();
    await client.query("BEGIN");
    existingUsers = await userRepo.list(client);
  });

  afterEach(async () => {
    try {
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    await db.pool.end();
  });

  const freshUser = (template) => {
    const taken = existingUsers.some((u) => u.email === template.email);
    return taken
      ? { ...template, email: `${Date.now()}.${template.email}` }
      : { ...template };
  };

  it("creates the correct user", async () => {
    const input = freshUser(userData.user1);
    const user = await userRepo.create(input, client);

    expect(user).toBeDefined();
    expect(user.fullName).toBe(input.full_name);
    expect(user.email).toBe(input.email);
  });

  it("returns the correct user using findById", async () => {
    const created = await userRepo.create(freshUser(userData.user2), client);
    const user = await userRepo.findById(created.id, client);

    expect(user).toBeDefined();
    expect(user.id).toBe(created.id);
    expect(user.full_name).toBe(created.full_name);
    expect(user.email).toBe(created.email);
  });

  it("returns the correct user using findByEmail", async () => {
    const created = await userRepo.create(freshUser(userData.user2), client);
    const user = await userRepo.findByEmail(created.email, client);

    expect(user).toBeDefined();
    expect(user.id).toBe(created.id);
    expect(user.full_name).toBe(created.full_name);
    expect(user.email).toBe(created.email);
  });

  it("returns the correct users list", async () => {
    const baseline = existingUsers.length;

    const created = [];
    for (const template of [userData.user1, userData.user2, userData.user3]) {
      created.push(await userRepo.create(freshUser(template), client));
    }

    const users = await userRepo.list(client);

    expect(Array.isArray(users)).toBe(true);
    expect(users.length).toBe(baseline + 3);
    for (const expected of created) {
      const found = users.find((u) => u.id === expected.id);
      expect(found).toBeDefined();
      expect(found.email).toBe(expected.email);
      expect(found.full_name).toBe(expected.full_name);
    }

    for (const old of existingUsers) {
      expect(users.some((u) => u.id === old.id)).toBe(true);
    }
  });
});
