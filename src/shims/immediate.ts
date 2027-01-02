export default function immediate(task: () => void): void {
  void Promise.resolve().then(task);
}
