"""Check explicit backwards passes and the Transformer's causal mask."""
import unittest

import numpy as np

import digits
import transformer
from common import cross_entropy


def check_gradient(test, params, gradient, objective):
    epsilon = 1e-5
    for key, parameter in params.items():
        index = np.unravel_index(np.abs(gradient[key]).argmax(), parameter.shape)
        value = parameter[index]
        parameter[index] = value + epsilon
        right = objective()
        parameter[index] = value - epsilon
        left = objective()
        parameter[index] = value
        numeric = (right - left) / (2*epsilon)
        test.assertAlmostEqual(gradient[key][index], numeric, delta=2e-7, msg=key)


class NumericalChecks(unittest.TestCase):
    def test_deep_network_gradients(self):
        params = digits.initialize((6, 5, 4, 3), 529, dtype=np.float64)
        x = np.random.default_rng(45).random((4, 6))
        y = np.array([0, 1, 2, 2])
        _, grad = digits.loss_and_grad(params, x, y)
        check_gradient(self, params, grad, lambda: cross_entropy(digits.forward(params, x)[-1], y))

    def test_transformer_gradients_with_shared_token_indices(self):
        config = dict(width=8, heads=2, inner=11, layers=2, context=5)
        params = transformer.initialize(7, config, 44, dtype=np.float64)
        x = np.array([[1, 2, 1, 4], [6, 2, 3, 1]])
        y = np.array([[2, 1, 4, 1], [2, 3, 1, 0]])
        _, grad = transformer.loss_and_grad(params, x, y, config)
        check_gradient(self, params, grad, lambda: cross_entropy(transformer.forward(params, x, config)[0], y))

    def test_future_tokens_do_not_change_prefix_logits(self):
        config = dict(width=8, heads=2, inner=11, layers=2, context=5)
        params = transformer.initialize(7, config, 44)
        a = transformer.forward(params, np.array([[1, 2, 3, 4, 5]]), config)[0]
        b = transformer.forward(params, np.array([[1, 2, 3, 6, 6]]), config)[0]
        np.testing.assert_array_equal(a[:, :3], b[:, :3])


if __name__ == "__main__":
    unittest.main()
