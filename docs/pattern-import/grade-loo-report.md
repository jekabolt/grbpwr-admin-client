# Grading accuracy

The leave-one-out check withheld one closed size at a time across 19 pieces with at least three closed sizes from Leah, Dyanna and Cassandra. It predicted from the two closest references and sampled the predicted outline every 0.5 mm against the original.

The median 95th-percentile error was 1.13 mm. For 73% of sizes the 95th percentile was within 2 mm. For 90% it was within 5 mm. This one-way measure can miss a skipped corner. Use it to assess predictions, never to certify the cut.

[Original measurements](https://github.com/jekabolt/grbpwr-admin-client/blob/b99fc2b1f07ccc73f5065b3b14ca595bbc49ea0a/docs/pattern-import/grade-loo-report.md) · [Reproduction script](https://github.com/jekabolt/grbpwr-admin-client/blob/b99fc2b1f07ccc73f5065b3b14ca595bbc49ea0a/scripts/pattern-import/grade-loo.mjs)
