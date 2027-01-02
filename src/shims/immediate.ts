export default function immediate(task: () => void): void {
  Promise.resolve().then(task);
}
