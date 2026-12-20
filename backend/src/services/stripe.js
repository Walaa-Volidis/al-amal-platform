import Stripe from 'stripe';

// Created on first use so a missing STRIPE_SECRET_KEY only breaks payments,
// not every route in the serverless function.
let stripe;
const getStripe = () => {
    if (!stripe) {
        if (!process.env.STRIPE_SECRET_KEY) {
            throw new Error('STRIPE_SECRET_KEY is not set');
        }
        stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    }
    return stripe;
};

export const createPayment = async (amount) => {
    try {
        const paymentIntent = await getStripe().paymentIntents.create({
            amount: amount * 100,
            payment_method_types: ['card'],
            currency: 'usd',
        });
       
        return { paymentIntent};

    } catch (err) {
        console.error('createPayment error:', err);
        throw err;
    }
};
