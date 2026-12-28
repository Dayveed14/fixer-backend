/** Ids in the address must be whole numbers; anything else is "not found". */
module.exports = function numericParams(router, ...names) {
  for (const name of names) {
    router.param(name, (req, res, next, value) =>
      /^[1-9]\d{0,9}$/.test(value) ? next() : res.status(404).json({ message: "Not found." }),
    );
  }
};
