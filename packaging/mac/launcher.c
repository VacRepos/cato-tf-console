/* Main executable of Cato TF Console.app: runs Resources/runtime/node Resources/launch.js.
   A small Mach-O program (rather than a shell script) so the bundle can be signed and notarized.
   Build: clang -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -O2 -o "Cato TF Console" launcher.c */
#include <mach-o/dyld.h>
#include <libgen.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(void) {
  char exe[PATH_MAX], real[PATH_MAX], node[PATH_MAX], js[PATH_MAX];
  uint32_t size = sizeof exe;
  if (_NSGetExecutablePath(exe, &size) != 0 || !realpath(exe, real)) return 1;
  char *dir = dirname(real); /* .../Contents/MacOS */
  snprintf(node, sizeof node, "%s/../Resources/runtime/node", dir);
  snprintf(js, sizeof js, "%s/../Resources/launch.js", dir);
  char *args[] = { node, js, NULL };
  execv(node, args);
  perror("Cato TF Console: could not start Node");
  return 1;
}
