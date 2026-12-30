// Isolated citizen-auth tests. Firebase and Supabase are mocked: no Firebase
// project, service account, or network connection is used by this suite.
const mockVerifyIdToken = jest.fn();

jest.mock("firebase-admin/app", () => ({
  cert: jest.fn((value) => value),
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(() => ({ name: "kenya-eye-citizen-auth" })),
}));

jest.mock("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: mockVerifyIdToken })),
}));

import { verifyCitizenToken } from "../src/auth/citizen-auth.guard";

const originalEnv = { ...process.env };

describe("citizen authentication providers", () => {
  beforeEach(() => {
    mockVerifyIdToken.mockReset();
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
      project_id: "test-project",
      client_email: "test@example.invalid",
      private_key: "test-only-key",
    });
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("verifies a Firebase ID token and uses its verified profile", async () => {
    mockVerifyIdToken.mockResolvedValue({
      uid: "firebase-user-1",
      email: "amina@example.com",
      name: "Amina Wanjiku",
    });

    await expect(verifyCitizenToken("firebase-id-token")).resolves.toEqual({
      id: "firebase-user-1",
      email: "amina@example.com",
      name: "Amina Wanjiku",
    });
    expect(mockVerifyIdToken).toHaveBeenCalledWith("firebase-id-token", false);
  });

  it("fails closed when Firebase does not verify the token", async () => {
    mockVerifyIdToken.mockRejectedValue(new Error("invalid token"));

    await expect(verifyCitizenToken("invalid-token")).resolves.toBeNull();
  });

  it("retains the Supabase fallback for the existing web client", async () => {
    mockVerifyIdToken.mockRejectedValue(new Error("not a Firebase token"));
    process.env.SUPABASE_URL = "http://supabase.test";
    process.env.SUPABASE_ANON_KEY = "test-anon-key";
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "web-user-1",
        email: "web@example.com",
        user_metadata: { full_name: "Web Citizen" },
      }),
    } as Response);

    await expect(verifyCitizenToken("web-access-token")).resolves.toEqual({
      id: "web-user-1",
      email: "web@example.com",
      name: "Web Citizen",
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "http://supabase.test/auth/v1/user",
      expect.objectContaining({
        headers: { Authorization: "Bearer web-access-token", apikey: "test-anon-key" },
      }),
    );
  });
});
