# Exact finite scalar segmentation study

This standalone native SCSS module studies abstract sorted integer words of length 1-12, labels -32 through 32, partitioned into a fixed positive number of nonempty contiguous blocks. It is separate from existing geographic/cartographic behavior. Nothing is sorted silently; unsorted or invalid inputs return null.

Each segment of length m has squared error Q-S²/m. Scaling by LCM(1,…,12)=27,720 yields an exact integer (mQ-S²)*(27720/m). Prefix sums form the cost in constant arithmetic per transition. Each DP cell stores minimal cost and number of equally optimal predecessor cut sets, summing ties; cuts are labelled by positions even when observations repeat. All integers fit in the exactly representable range of Sass's numerical model. Runtime has O(k n²) arithmetic transitions (Sass persistent collection overhead is separate).

The existing native statistics test imports this study directly and independently enumerates 511 cut sets across 210 finite populations, comparing pairwise squared differences with the DP and exact tie counts. The twelve identical labels split into six blocks have 462 zero-cost cuts. Further milestones will add rank/unrank, per-boundary support and detached proofs before packaging. No claim is made for real-world datasets or unrestricted input.
