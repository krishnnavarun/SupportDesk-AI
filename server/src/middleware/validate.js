/**
 * Reusable Zod request body validation middleware.
 *
 * Usage:
 *   router.post("/login", validate(loginSchema), asyncHandler(loginController));
 */

export function validate(schema) {
  return (req, _res, next) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      next(err); // Forward ZodError to global errorHandler -> consistent 422 JSON
    }
  };
}
