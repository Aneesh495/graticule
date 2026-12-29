#!/usr/bin/env bash

# Graticule Comprehensive Verification Pipeline
# Runs all linters, compile-time test suites, integration tests, and build checks.
# Strictly enforces zero em dashes, zero compiler warnings, and zero broken tests.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

COLOR_RESET="\033[0m"
COLOR_BOLD="\033[1m"
COLOR_GREEN="\033[32m"
COLOR_CYAN="\033[36m"
COLOR_RED="\033[31m"

echo -e "\n${COLOR_BOLD}${COLOR_CYAN}====================================================${COLOR_RESET}"
echo -e "${COLOR_BOLD}${COLOR_CYAN}        GRATICULE VERIFICATION PIPELINE             ${COLOR_RESET}"
echo -e "${COLOR_BOLD}${COLOR_CYAN}====================================================${COLOR_RESET}\n"

# Step 1: Strict Em Dash and En Dash Linter
echo -e "${COLOR_BOLD}[1/6] Scanning codebase for forbidden dash characters...${COLOR_RESET}"
python3 scripts/lint_no_em_dashes.py
echo -e "${COLOR_GREEN}✓ Dash linting passed cleanly.${COLOR_RESET}\n"

# Step 2: Unit Test Suite
echo -e "${COLOR_BOLD}[2/6] Executing pure Sass unit test suites...${COLOR_RESET}"
./test/run_all_tests.js
node --test test/integration/assertion-accounting.test.js test/integration/kde-work.test.js
echo -e "${COLOR_GREEN}✓ All unit test suites passed.${COLOR_RESET}\n"

# Step 3: Compilation Verification
echo -e "${COLOR_BOLD}[3/6] Verifying clean compilation across all entrypoints...${COLOR_RESET}"
./test/integration/compilation_test.js
echo -e "${COLOR_GREEN}✓ Clean compilation verified with zero warnings.${COLOR_RESET}\n"

# Step 4: Geodesic & Precision Benchmarks
echo -e "${COLOR_BOLD}[4/6] Running geodetic precision benchmarks...${COLOR_RESET}"
./test/integration/precision_test.js
python3 test/test_benchmark_compiler.py
echo -e "${COLOR_GREEN}✓ Geodetic precision benchmarks verified.${COLOR_RESET}\n"

# Step 5: CLI Executable Verification
echo -e "${COLOR_BOLD}[5/6] Verifying Graticule CLI executable...${COLOR_RESET}"
node --test test/integration/showroom-query.test.js test/integration/serve-port.test.js
./bin/graticule list-projections > /dev/null
./bin/graticule project 0 45 --proj=mercator > /dev/null
./bin/graticule project 0 45 --proj=plate-carree > /dev/null
./bin/graticule project 135 90 --proj=mollweide > /dev/null
./bin/graticule project -80 -90 --proj=mollweide > /dev/null
decimal_output="$(./bin/graticule project -7.3e1 +.5 --proj=mercator)"
node -e 'const p = JSON.parse(process.argv[1]); if (p.input.lon !== -73 || p.input.lat !== 0.5) process.exit(1)' "$decimal_output"
for coords in '0x10 0' '0 0b10' '0 0o10'; do
  read -r lon lat <<< "$coords"
  if invalid_output="$(./bin/graticule project "$lon" "$lat" 2>&1)"; then
    echo "Non-decimal coordinate silently succeeded: $coords"
    exit 1
  fi
  grep -q 'Longitude and latitude must be finite decimal numbers' <<< "$invalid_output"
done
if invalid_output="$(./bin/graticule project 2 45 --proj=not-a-real-projection 2>&1)"; then
  echo "Unknown projection silently succeeded."
  exit 1
fi
grep -q 'Unknown projection: not-a-real-projection' <<< "$invalid_output"
echo -e "${COLOR_GREEN}✓ CLI executable verified.${COLOR_RESET}\n"

# Step 6: Production Build Verification
echo -e "${COLOR_BOLD}[6/6] Verifying production build artifacts in dist/...${COLOR_RESET}"
./bin/graticule build > /dev/null
if [[ ! -f "dist/graticule.css" || ! -f "dist/graticule.min.css" ]]; then
  echo -e "${COLOR_RED}Build artifacts missing from dist/${COLOR_RESET}"
  exit 1
fi
echo -e "${COLOR_GREEN}✓ Production build artifacts verified.${COLOR_RESET}\n"

echo -e "${COLOR_BOLD}${COLOR_GREEN}====================================================${COLOR_RESET}"
echo -e "${COLOR_BOLD}${COLOR_GREEN}   ALL VERIFICATION PASSES COMPLETED SUCCESSFULLY   ${COLOR_RESET}"
echo -e "${COLOR_BOLD}${COLOR_GREEN}====================================================${COLOR_RESET}\n"
