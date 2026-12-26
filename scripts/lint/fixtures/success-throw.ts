// What house/success-throw-heard must refuse (expected.txt), and what it lets stand.
const read = Promise.resolve([1]);
const say = (error: unknown) => console.warn(error);
read.then(
  (list) => list.map(String),
  (error: unknown) => say(error)
);

read.then((list) => list.map(String)).catch((error: unknown) => say(error));
read.then(
  () => undefined,
  () => undefined
);
export const held = async () =>
  await read.then(
    (list) => list.length,
    (error: unknown) => say(error)
  );
